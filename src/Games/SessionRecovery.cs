using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace HEXSHIFT.Engine
{
    // This is a short-lived continuation of an established connection, never
    // a Play request. No executable launch, process handle or action queue.
    internal sealed class SessionRecovery
    {
        internal enum Step { Waiting, Reconnect, DifferentCountry, Expired }
        internal const int LifetimeMs = 180000;
        const int SampleMs = 750;
        readonly string game, path;
        readonly int pid;
        readonly long start;
        readonly Func<int, string, string> probe;
        internal readonly string Country;
        internal readonly IDictionary<string, decimal> Values;
        internal readonly long Deadline;
        bool confirmedOnce;
        int delay = SampleMs;
        long next;

        internal SessionRecovery(SessionResume snapshot, IEnumerable<Feature> features,
            string game, int pid, long start, string path, string country, long now)
        {
            this.game = game;
            this.pid = pid;
            this.start = start;
            this.path = path;
            Country = country;
            probe = snapshot.Probe;
            Deadline = now + LifetimeMs;
            next = now + SampleMs;

            // Re-check the module's request against the trusted catalog. A
            // position, person or one-time action never survives a reload.
            Values = new Dictionary<string, decimal>(StringComparer.Ordinal);
            foreach (var feature in features)
            {
                decimal value;
                if (feature.game == game && feature.mode == "external" && feature.targets == null &&
                    (feature.kind == "modifier" || feature.kind == "toggle") &&
                    snapshot.Values.TryGetValue(feature.id, out value) && value != 0 &&
                    value >= feature.min && value <= feature.max)
                    Values.Add(feature.id, value);
            }
        }

        internal bool Matches(string currentGame, int currentPid, long currentStart, string currentPath)
        {
            return game == currentGame && pid == currentPid && start == currentStart &&
                String.Equals(path, currentPath, StringComparison.OrdinalIgnoreCase);
        }

        internal Step Observe(long now)
        {
            if (now >= Deadline) return Step.Expired;
            if (now < next) return Step.Waiting;

            string tag;
            try { tag = probe(pid, path); }
            catch (InvalidOperationException) { tag = null; } // Incomplete game data.
            if (String.IsNullOrEmpty(tag))
            {
                confirmedOnce = false;
                next = now + delay;
                delay = Math.Min(6000, delay * 2);
                return Step.Waiting;
            }
            if (tag != Country) return Step.DifferentCountry;

            next = now + SampleMs;
            var result = confirmedOnce ? Step.Reconnect : Step.Waiting;
            confirmedOnce = !confirmedOnce;
            delay = SampleMs;
            return result;
        }

        internal void BackOff(long now)
        {
            confirmedOnce = false;
            next = now + 6000;
        }
    }

    sealed partial class EngineHost
    {
        void SuspendSession(Exception error)
        {
            SessionRecovery pending = null;
            try
            {
                if (sessionEstablished && settings.Offline && !shuttingDown && !draining &&
                    !String.IsNullOrEmpty(Active.Country))
                {
                    var snapshot = Active.CaptureResume();
                    if (snapshot != null)
                        pending = new SessionRecovery(snapshot, features, game, sessionPid, sessionTicks,
                            sessionPath, Active.Country, keyClock.ElapsedMilliseconds);
                }
            }
            catch (Exception captureError) { Log("Session capture: " + captureError); }
            finally { Detach(); }
            recovery = pending;
            if (pending == null) message = error.Message;
            else Log("Session suspended: " + error.Message);
        }

        void StopRecovery(string reason)
        {
            recovery = null;
            status = Active.Status;
            Notice("자동 재연결 중지", reason, true);
        }

        // Called only from the normal host heartbeat, after RefreshProcess
        // checked the exact executable path, PID and start timestamp.
        async Task ResumeAfterLoad(long now)
        {
            var pending = recovery;
            if (pending == null || fixture || scanning || busy || draining || shuttingDown) return;
            SessionRecovery.Step step;
            try { step = pending.Observe(now); }
            catch (Exception error)
            {
                Log("Session probe: " + error);
                StopRecovery("게임 상태를 확인한 뒤 다시 연결하세요.");
                return;
            }
            if (step == SessionRecovery.Step.Waiting) return;
            if (step == SessionRecovery.Step.DifferentCountry)
            {
                StopRecovery("플레이 국가가 변경되었습니다. 다시 연결하세요.");
                return;
            }

            // Keep the budget across rapid disconnect/reconnect cycles, not
            // just retries inside one save load. Explicit Play starts fresh.
            while (recoveryAttempts.Count > 0 && now - recoveryAttempts.Peek() >= SessionRecovery.LifetimeMs)
                recoveryAttempts.Dequeue();
            if (step == SessionRecovery.Step.Expired || recoveryAttempts.Count >= 3)
            {
                StopRecovery("게임을 불러온 뒤 다시 연결하세요.");
                return;
            }
            recoveryAttempts.Enqueue(now);

            bool restoring = false;
            Active.ResumeCountry = pending.Country;
            var token = BeginConnection();
            try
            {
                Exception error;
                try
                {
                    long remaining = pending.Deadline - keyClock.ElapsedMilliseconds;
                    if (remaining <= 0) throw new TimeoutException();
                    connectCancellation.CancelAfter((int)remaining);
                    await OpenSession(token);
                    RefreshProcess();
                    token.ThrowIfCancellationRequested();
                    if (!Active.Connected || Active.Country != pending.Country)
                        throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");
                    Active.Check();
                    if (keyClock.ElapsedMilliseconds >= pending.Deadline) throw new TimeoutException();
                    // After this point a pending operation may already have been
                    // acknowledged by the game. Never replay it on an exception.
                    restoring = true;
                    await Active.RestoreResume(pending.Values, token);
                    token.ThrowIfCancellationRequested();
                    recovery = null;
                    sessionEstablished = true;
                    message = Active.Country + " · 직접 연결";
                    return;
                }
                catch (Exception failure) { error = failure; }

                // The scanner owns cleanup even on a user cancellation.
                // DrainSession waits until it has detached before resuming.
                var loading = error as InvalidOperationException;
                bool current = recovery == pending && !draining && !shuttingDown;
                bool retry = current && !restoring && !token.IsCancellationRequested &&
                    loading != null && Active.CanWaitForGame(loading) && recoveryAttempts.Count < 3;
                if (restoring && Active.Connected)
                {
                    // A timeout can fall between two acknowledged effects.
                    // Only the original session may release those effects.
                    try
                    {
                        if (selected == null || selected.HasExited ||
                            !pending.Matches(game, selected.Id, selected.StartTime.ToUniversalTime().Ticks,
                                selected.MainModule.FileName) || Active.Country != pending.Country)
                            throw new InvalidOperationException("게임 상태가 변경되었습니다.");
                        Active.Check();
                        await Active.BeforeDisconnect();
                    }
                    catch (Exception cleanup)
                    {
                        Log("Session recovery cleanup: " + cleanup);
                        Notice("이전 보정 확인 필요", "복원 중 해제된 연결을 확인하세요.", true);
                    }
                }
                Detach();
                if (retry)
                {
                    pending.BackOff(keyClock.ElapsedMilliseconds);
                    recovery = pending;
                }
                else if (current)
                {
                    Log("Session reconnect: " + error);
                    StopRecovery("게임 상태를 확인한 뒤 다시 연결하세요.");
                }
            }
            finally
            {
                Active.ResumeCountry = null;
                EndConnection();
            }
        }
    }
}
