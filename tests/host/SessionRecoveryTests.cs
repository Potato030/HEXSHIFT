using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine
{
    // The test executable is the only process ever selected. It contains
    // the real host protocol but no trainer, game code, launcher or interop.
    sealed class ResumeFixture : GameModule
    {
        internal bool valid = true, linked, holdConnect, holdRetry, failRetry, holdRestore, wrongCountry, optOut;
        internal int probes, opens, retries, restores, writes, loading, releases;
        internal Exception restoreError;
        internal bool failRelease;
        internal TaskCompletionSource<bool> pendingRelease;
        internal string tag = "KOR";
        internal IDictionary<string, decimal> restored;
        readonly Dictionary<string, decimal> applied = new Dictionary<string, decimal>();
        bool connected;
        public override string Id { get { return "fixture"; } }
        public override bool Connected { get { return connected; } }
        public override bool Ready(Feature f) { return connected; }
        internal override bool CanRetryLink { get { return connected && !linked; } }

        static Task Hold(CancellationToken token)
        {
            var done = new TaskCompletionSource<bool>();
            token.Register(() => done.TrySetCanceled());
            return done.Task;
        }

        public override Task Connect(Process process, string path, CancellationToken token)
        {
            using (var self = Process.GetCurrentProcess())
                if (self.Id != process.Id || self.MainModule.FileName != path)
                    throw new Exception("Only the test executable is allowed.");
            opens++;
            connected = true;
            country = tag;
            if (Resuming)
            {
                if (ResumeCountry != "KOR") throw new Exception("Resume country");
                if (holdConnect) return Hold(token);
                if (loading > 0) { loading--; throw new GameLoadingException("loading"); }
                if (wrongCountry) country = "FRA";
            }
            return Task.FromResult(true);
        }

        public override void Check()
        {
            if (!valid || !connected) throw new InvalidOperationException("country unavailable");
        }

        internal void SwitchCountry() { country = "FRA"; }

        public override Task Apply(Feature f, bool? enabled)
        {
            writes++;
            if (f.id == "invalid") throw new ArgumentException("unsupported precision");
            applied[f.id] = f.value;
            return Task.FromResult(true);
        }

        public override bool Enabled(Feature f) { return applied.ContainsKey(f.id); }
        public override decimal AppliedValue(Feature f) { return applied[f.id]; }

        internal override SessionResume CaptureResume()
        {
            if (optOut) return null;
            return new SessionResume((pid, path) => { probes++; return tag; },
                new Dictionary<string, decimal>
                {
                    {"boost", 5}, {"morale", 1}, {"negative", -3}, {"site", 8},
                    {"once", 1}, {"number", 9}, {"invalid", 11}, {"zero", 0}, {"unknown", 1}
                });
        }

        internal override Task RestoreResume(IDictionary<string, decimal> values, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            restores++;
            restored = values;
            if (restoreError != null) throw restoreError;
            if (holdRestore) return Hold(token);
            return Task.FromResult(true);
        }

        public override Task BeforeDisconnect()
        {
            releases++;
            if (failRelease) throw new TimeoutException("cleanup reply lost");
            return pendingRelease == null ? Task.FromResult(true) : pendingRelease.Task;
        }

        internal override Task RetryLink(CancellationToken token)
        {
            retries++;
            if (failRetry) throw new TimeoutException();
            if (holdRetry) return Hold(token);
            linked = true;
            return Task.FromResult(true);
        }

        public override void Disconnect()
        {
            applied.Clear();
            country = "";
            busy = linked = connected = false;
        }
    }

    sealed partial class EngineHost
    {
        static int checks;
        static void Verify(bool ok, string label)
        {
            if (!ok) throw new Exception(label);
            checks++;
        }

        static void Reject<T>(Task action, string label) where T : Exception
        {
            try { action.GetAwaiter().GetResult(); }
            catch (T) { checks++; return; }
            throw new Exception(label);
        }

        static void Policy()
        {
            var replies = new Queue<string>(new[] { "KOR", null, "KOR", "KOR" });
            var snap = new SessionResume((pid, path) =>
            {
                var reply = replies.Dequeue();
                if (reply == null) throw new InvalidOperationException();
                return reply;
            }, new Dictionary<string, decimal>());
            var plan = new SessionRecovery(snap, new Feature[0], "game", 1, 2, "A", "KOR", 0);
            Verify(plan.Matches("game", 1, 2, "a"), "path comparison");
            Verify(!plan.Matches("other", 1, 2, "A") && !plan.Matches("game", 2, 2, "A") &&
                !plan.Matches("game", 1, 3, "A") && !plan.Matches("game", 1, 2, "B"), "identity guards");
            foreach (var now in new[] { 0, 749, 750, 750, 1500, 2250 })
                Verify(plan.Observe(now) == SessionRecovery.Step.Waiting, "two distinct, stable observations");
            Verify(plan.Observe(3000) == SessionRecovery.Step.Reconnect, "stable after interrupted reads");
            Verify(plan.Observe(plan.Deadline) == SessionRecovery.Step.Expired, "no reads after timeout");
        }

        ResumeFixture Fake { get { return (ResumeFixture)Active; } }

        long Interrupt(bool applying = false)
        {
            if (!Active.Connected) Connect().GetAwaiter().GetResult();
            Fake.valid = false;
            if (applying) Reject<InvalidOperationException>(Apply(features[0], true), "write on invalid identity");
            else RefreshProcess();
            Fake.valid = true;
            var state = Snapshot();
            Verify(recovery != null && !Active.Connected && Active.Country == "" && sessionPid == 0 &&
                !sessionEstablished && !features.Any(Ready) && (bool)state["scanning"] &&
                (bool)state["resuming"] && !(bool)state["connected"], "old session not immediately retired");
            return recovery.Deadline - SessionRecovery.LifetimeMs;
        }

        Task ObservePair(long start)
        {
            ResumeAfterLoad(start + 750).GetAwaiter().GetResult();
            return ResumeAfterLoad(start + 1500);
        }

        void AssertRecoveryStopped(long start, int previousRestores, int expectedReleases, string label)
        {
            Verify(!scanning && !Active.Resuming && !Active.Connected && !sessionEstablished &&
                recovery == null && Fake.releases == expectedReleases, label + ": expected " +
                expectedReleases + " releases at detach, got " + Fake.releases);
            // Neither a second heartbeat nor a late UI request may repeat the
            // ambiguous restore or release already acknowledged effects twice.
            ObservePair(start + 10000).GetAwaiter().GetResult();
            CancelAndDetach().GetAwaiter().GetResult();
            Verify(Fake.restores == previousRestores + 1 && Fake.writes == 0 && Fake.releases == expectedReleases,
                label + ": interrupted operation was replayed");
        }

        void FailedRestore(Exception error, bool failRelease)
        {
            var f = Fake;
            int restores = f.restores, releases = f.releases;
            f.restoreError = error;
            f.failRelease = failRelease;
            long start = Interrupt();
            ObservePair(start).GetAwaiter().GetResult();
            f.restoreError = null;
            f.failRelease = false;
            AssertRecoveryStopped(start, restores, releases + 1, error.Message);
        }

        void CancelRestore(string label, bool manual, Action invalidate = null)
        {
            var f = Fake;
            int restores = f.restores, releases = f.releases;
            f.holdRestore = true;
            long start = Interrupt();
            var pending = ObservePair(start);
            Verify(f.restores == restores + 1 && f.Connected && f.Resuming && scanning &&
                !pending.IsCompleted && !Ready(features[0]), label + ": not restoring");
            if (invalidate != null) invalidate();
            if (manual) CancelAndDetach().GetAwaiter().GetResult();
            else connectCancellation.Cancel();
            pending.GetAwaiter().GetResult();
            f.holdRestore = false;
            f.valid = true;
            AssertRecoveryStopped(start, restores, releases + (invalidate == null ? 1 : 0), label);
        }

        void RecoveryCleanup()
        {
            FailedRestore(new GameLoadingException("ambiguous restore"), false);
            FailedRestore(new TimeoutException("restore timeout"), false);
            FailedRestore(new TimeoutException("restore and release timed out"), true);
            CancelRestore("restore token cancelled", false);
            CancelRestore("explicit disconnect", true);
            CancelRestore("country changed", false, Fake.SwitchCountry);
            CancelRestore("identity read failed", false, () => Fake.valid = false);
            CancelRestore("process lost", false, () => { selected.Dispose(); selected = null; });
            CancelRestore("explicit disconnect after country change", true, Fake.SwitchCountry);
            CancelRestore("explicit disconnect after invalid identity", true, () => Fake.valid = false);
            CancelRestore("explicit disconnect after process loss", true, () => { selected.Dispose(); selected = null; });

            var f = Fake;
            int restores = f.restores, releases = f.releases;
            f.holdRestore = true;
            f.pendingRelease = new TaskCompletionSource<bool>();
            long start = Interrupt();
            var pending = ObservePair(start);
            var first = CancelAndDetach();
            var second = CancelAndDetach();
            Verify(first == second && !first.IsCompleted && !pending.IsCompleted && draining && scanning &&
                f.releases == releases + 1 && !Ready(features[0]), "must await one release before disconnecting");
            f.pendingRelease.SetResult(true);
            Task.WhenAll(pending, first, second).GetAwaiter().GetResult();
            f.pendingRelease = null;
            f.holdRestore = false;
            AssertRecoveryStopped(start, restores, releases + 1, "duplicate explicit disconnect");
        }

        void RetryTests()
        {
            var f = Fake;
            int pid = selected.Id;
            int opens = f.opens;
            Verify((bool)Snapshot()["canRetryLink"], "optional retry");
            Reject<InvalidOperationException>(RetryLink(game, pid + 1, "KOR"), "wrong process");
            Reject<InvalidOperationException>(RetryLink(game, pid, "FRA"), "wrong country");
            Reject<InvalidOperationException>(RetryLink("other", pid, "KOR"), "wrong game");
            Verify(f.retries == 0, "stale retry ran");
            f.failRetry = true;
            Reject<TimeoutException>(RetryLink(game, pid, "KOR"), "optional timeout");
            f.failRetry = false;
            Verify(Ready(features[0]) && sessionEstablished, "timeout discarded base");
            f.holdRetry = true;
            var retry = RetryLink(game, pid, "KOR");
            Verify(scanning && !Ready(features[0]) && !retry.IsCompleted, "retry exclusivity");
            Reject<InvalidOperationException>(RetryLink(game, pid, "KOR"), "overlapping retry");
            connectCancellation.Cancel();
            Reject<OperationCanceledException>(retry, "cancel ignored");
            f.holdRetry = false;
            Verify(Ready(features[0]) && sessionEstablished, "cancel discarded base");
            RetryLink(game, pid, "KOR").GetAwaiter().GetResult();
            Verify(f.opens == opens && f.retries == 3 && !(bool)Snapshot()["canRetryLink"], "duplicate open");
            Reject<InvalidOperationException>(RetryLink(game, pid, "KOR"), "already linked");
        }

        void PresetTests()
        {
            SelectGame("fixture").GetAwaiter().GetResult();
            Connect().GetAwaiter().GetResult();
            var boost = features.Single(f => f.id == "boost");
            var p = new Dictionary<string, object> {
                {"game", game}, {"id", boost.id}, {"country", "KOR"}, {"processId", selected.Id}, {"value", 3.25m}
            };
            foreach (var change in new Dictionary<string, object> {
                {"game", "other"}, {"country", "FRA"}, {"processId", selected.Id + 1}
            })
            {
                var stale = new Dictionary<string, object>(p);
                stale[change.Key] = change.Value;
                Reject<InvalidOperationException>(RestoreSavedMode(boost, stale, true), "wrong " + change.Key);
            }
            settings.Offline = false;
            Reject<InvalidOperationException>(RestoreSavedMode(boost, p, true), "not offline");
            settings.Offline = true;
            Spec.integers = true;
            Reject<ArgumentOutOfRangeException>(RestoreSavedMode(boost, p, true), "fractional integer");
            Spec.integers = false;
            Verify(Fake.writes == 0 && !settings.SavedModes.ContainsKey(game), "preset changed inactive memory");

            boost.step = 10;
            RestoreSavedMode(boost, p, true).GetAwaiter().GetResult();
            Verify(Fake.writes == 1 && Fake.Enabled(boost) && Fake.AppliedValue(boost) == 3.25m &&
                !settings.SavedModes.ContainsKey(game), "preset applied without enabling memory");
            Reject<InvalidOperationException>(RestoreSavedMode(boost, p, true), "already enabled");
            SetValue(boost, 8);
            var row = new JavaScriptSerializer().Serialize(Describe(boost));
            Verify(row.Contains("\"appliedValue\":3.25") && boost.value == 8, "export used draft instead of active value");
            SetModeSave(new Dictionary<string, object> {{"game", game}, {"enabled", true}});
            var saved = settings.SavedModes[game];
            Verify(saved[boost.id] == 3.25m, "remembered the wrong boost");
            p["id"] = "morale";
            p["value"] = 0;
            RestoreSavedMode(Find(p), p, true).GetAwaiter().GetResult();
            Verify(Fake.writes == 2 && saved["morale"] == 0 && saved.Count == 2, "legacy toggle not captured");

            p["id"] = "invalid";
            p["value"] = 2;
            var rejected = Find(p);
            decimal prior = rejected.value;
            Reject<ArgumentException>(RestoreSavedMode(rejected, p, true), "module rejection");
            Verify(rejected.value == prior && !saved.ContainsKey(rejected.id), "failed effect persisted");
            CancelAndDetach().GetAwaiter().GetResult();
            Reject<InvalidOperationException>(RestoreSavedMode(boost, new Dictionary<string, object> {
                {"game", game}, {"id", boost.id}, {"country", "KOR"}, {"processId", selected.Id}, {"value", 3.25m}
            }, true), "disconnected preset");
        }

        void Exercise()
        {
            var f = Fake;
            f.valid = false;
            Reject<InvalidOperationException>(Connect(), "invalid initial connection");
            Verify(recovery == null && !Active.Connected, "auto-attach without previous session");
            f.valid = true;
            long start = Interrupt(true);
            Verify(f.writes == 0, "a blocked operation ran");
            ObservePair(start).GetAwaiter().GetResult();
            Verify(sessionEstablished && recovery == null && Active.Connected && !Active.Resuming &&
                f.restores == 1 && f.writes == 0, "reconnect same player");
            Verify(f.restored.Count == 3 && f.restored["morale"] == 1 && f.restored["boost"] == 5 &&
                f.restored["negative"] == -3, "only non-target persistent values");
            RetryTests();

            start = Interrupt();
            int opens = f.opens, probes = f.probes;
            f.tag = null;
            for (var i = 0; i < 60; i++) ResumeAfterLoad(start + i * 750).GetAwaiter().GetResult();
            Verify(f.opens == opens && f.probes - probes < 12 && recovery != null, "loading backoff");
            ResumeAfterLoad(recovery.Deadline).GetAwaiter().GetResult();
            Verify(recovery == null && !scanning && !Active.Connected, "bounded timeout");
            f.tag = "KOR";
            start = Interrupt();
            f.tag = "FRA";
            ObservePair(start).GetAwaiter().GetResult();
            Verify(recovery == null && !Active.Connected && f.restores == 1, "different country");
            f.tag = "KOR";
            f.wrongCountry = true;
            ObservePair(Interrupt()).GetAwaiter().GetResult();
            Verify(recovery == null && !Active.Connected && f.restores == 1, "country changed during open");
            f.wrongCountry = false;

            start = Interrupt();
            CancelAndDetach().GetAwaiter().GetResult();
            ObservePair(start).GetAwaiter().GetResult();
            Verify(recovery == null && !Active.Connected && f.restores == 1, "explicit disconnect");
            Interrupt();
            string path = settings.PathFor(game, Spec);
            settings.AssignPath(game, Spec, path + ".missing");
            RefreshProcess();
            Verify(recovery == null && selected == null && !Active.Connected, "process lost");
            settings.AssignPath(game, Spec, path);
            RefreshProcess();
            Verify(!Active.Connected && recovery == null, "unexpected relaunch");

            start = Interrupt();
            f.loading = 3;
            opens = f.opens;
            for (int i=0; i<5; i++) ObservePair(start + i * 10000).GetAwaiter().GetResult();
            Verify(f.opens == opens + 3 && !Active.Connected && recovery == null && f.releases == 0,
                "scan limit or premature release");
            RecoveryCleanup();
            int restored = f.restores, released = f.releases;
            f.optOut = true;
            Connect().GetAwaiter().GetResult();
            f.valid = false;
            RefreshProcess();
            Verify(recovery == null && !Active.Connected, "non-participating module");
            f.optOut = false;
            f.valid = true;
            f.holdConnect = true;
            var pending = ObservePair(Interrupt());
            Verify(scanning && !pending.IsCompleted && !Ready(features[0]), "scanning while opening");
            SelectGame("other").GetAwaiter().GetResult();
            pending.GetAwaiter().GetResult();
            Verify(game == "other" && !scanning && recovery == null && !f.Connected &&
                f.restores == restored && f.releases == released && f.writes == 0, "game switch cancelled pending work");
        }

        [STAThread]
        static void Main()
        {
            Policy();
            var folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resume-" + Guid.NewGuid().ToString("N"));
            var resources = Directory.CreateDirectory(Path.Combine(folder, "resources")).FullName;
            var writer = Console.Out;
            try
            {
                string path;
                using (var self = Process.GetCurrentProcess()) path = self.MainModule.FileName;
                var name = Path.GetFileName(path);
                var serializer = new JavaScriptSerializer();
                File.WriteAllText(Path.Combine(resources, "catalog.json"), serializer.Serialize(new {
                    defaultGame = "fixture", games = new {
                        fixture = new { kind = "trainer", executable = name },
                        other = new { kind = "preview", executable = name }
                    }
                }));
                var rows = new[] { "boost", "morale", "negative", "site", "once", "number", "invalid", "zero" };
                File.WriteAllText(Path.Combine(resources, "features.json"), serializer.Serialize(rows.Select(id => new {
                    id, game = "fixture", mode = "external", min = -10, max = 10,
                    kind = id == "number" ? "number" : id == "morale" ? "toggle" : id == "once" ? "action" : "modifier",
                    targets = id == "site" ? new[] { "selection" } : null
                }).ToArray()));
                Console.SetOut(TextWriter.Null);
                using (var host = new EngineHost(folder, Path.Combine(folder, "data"), false))
                {
                    // Never call Start/Discover: drive only this test process
                    // by hand, with hotkeys disabled and no game installed.
                    SynchronizationContext.SetSynchronizationContext(null);
                    host.settings.Hotkeys = false;
                    host.settings.Paths["fixture"] = host.settings.Paths["other"] = path;
                    host.Exercise();
                    host.PresetTests();
                }
            }
            finally
            {
                Console.SetOut(writer);
                Directory.Delete(folder, true);
            }
            Console.WriteLine("Host recovery: {0} checks passed using only the fixture process.", checks);
        }
    }
}
