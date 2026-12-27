using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace HEXSHIFT.Engine.Victoria3
{
    sealed class VictoriaModule : GameModule
    {
        const string Loading = "국가를 선택하고 게임을 시작하세요.";
        const string Changed = "게임 또는 국가가 변경되었습니다. 다시 연결하세요.";
        VictoriaProfile profile;
        readonly int timeout;
        IDisposable lease;
        VictoriaWidget widget;
        VictoriaState current;
        HashSet<string> active = new HashSet<string>(StringComparer.Ordinal);
        bool stopping;
        int processId;
        DateTime started, lastRead, pendingSince;
        string pending;

        internal VictoriaModule() { timeout = 4000; }

        protected override void Load()
        {
            // The game can read saves under redirected Documents yet fail to
            // open its scripts there. Keep the working set in the app's local
            // profile, isolated per Windows user and per build identity.
            if (profile == null)
                profile = new VictoriaProfile(Path.Combine(data, "..", "profiles", Id));
        }

        internal VictoriaModule(string folder, int timeoutMs = 4000)
        {
            profile = new VictoriaProfile(folder);
            timeout = timeoutMs;
        }

        public override string Id { get { return "victoria3"; } }
        internal override IEnumerable<string> RetiredFeatureIds { get { yield return "V3_retool"; } }
        public override bool Connected { get { return current != null; } }
        public override string[] PrepareLaunch() { return profile.Prepare(root); }
        public override string PrepareSaveFolder() { return profile.PrepareSaveFolder(); }

        public override bool WaitingForGame(string reason) { return reason == Loading; }

        public override async Task Connect(Process process, string path, CancellationToken cancellation)
        {
            cancellation.ThrowIfCancellationRequested();
            if (lease != null) throw new InvalidOperationException("이미 연결을 진행하고 있습니다.");
            started = process.StartTime.ToUniversalTime();
            if (!profile.IsCurrentRun(started))
            {
                if (profile.Installed && DateTime.UtcNow - started < TimeSpan.FromSeconds(35))
                    throw new InvalidOperationException(Loading);
                throw new InvalidOperationException("Victoria 3를 종료한 후 HEXSHIFT의 플레이로 실행하세요.");
            }
            processId = process.Id;
            stopping = false;
            string[] regions = VictoriaRegions.ForGame(process, path);
            lease = profile.Acquire();
            widget = new VictoriaWidget(regions);
            try
            {
                profile.Publish(widget.Open());
                string reply = await Receive(widget.Session, cancellation, true);
                cancellation.ThrowIfCancellationRequested();
                if (reply == "_blocked")
                    throw new InvalidOperationException("업적과 철인 모드를 끈 싱글플레이에서 연결하세요.");
                var state = VictoriaState.Parse(reply);
                if (process.HasExited) throw new InvalidOperationException(Changed);
                widget.CountryId = state.CountryId;
                country = state.Tag;
                current = state;
                // Arm the country/seed guard before the UI enables any action.
                await Refresh(cancellation);
            }
            catch
            {
                Disconnect();
                throw;
            }
        }

        async Task<string> Receive(string marker, CancellationToken token, bool opening = false)
        {
            var clock = Stopwatch.StartNew();
            while (clock.ElapsedMilliseconds < timeout)
            {
                token.ThrowIfCancellationRequested();
                string reply = profile.Reply(marker);
                if (reply != null) return reply;
                if (!opening && profile.Reply(widget.Lost) != null)
                    throw new InvalidOperationException(Changed);
                if (stopping && clock.ElapsedMilliseconds >= 900) throw new OperationCanceledException();
                await Task.Delay(45, token);
            }
            if (opening) throw new InvalidOperationException(Loading);
            throw new InvalidOperationException("게임 응답을 확인하지 못해 연결을 해제했습니다. 적용 결과를 확인하세요.");
        }

        void Read(string reply)
        {
            var next = VictoriaState.Parse(reply);
            if (next.CountryId != widget.CountryId || next.Tag != country)
                throw new InvalidOperationException(Changed);
            current = next;
            lastRead = DateTime.UtcNow;
        }

        async Task Refresh(CancellationToken token)
        {
            string marker = VictoriaWidget.Nonce();
            profile.Publish(widget.Request(marker, active));
            Read(await Receive(marker, token));
        }

        public override void Check()
        {
            if (!Connected || busy) return;
            if (!profile.Installed || profile.Reply(widget.Lost) != null)
                throw new InvalidOperationException(Changed);
            if (pending == null) return;
            string reply = profile.Reply(pending);
            if (reply != null)
            {
                pending = null;
                Read(reply);
            }
            else if (DateTime.UtcNow - pendingSince > TimeSpan.FromSeconds(12))
                throw new InvalidOperationException("게임 응답이 없습니다. 다시 연결하세요.");
        }

        // A read-only refresh never locks out a hotkey. An explicit command
        // supersedes a pending read, never another user command.
        public override Task Poll()
        {
            if (Connected && !busy && !stopping && pending == null &&
                DateTime.UtcNow - lastRead >= TimeSpan.FromSeconds(30))
            {
                pendingSince = DateTime.UtcNow;
                pending = VictoriaWidget.Nonce();
                profile.Publish(widget.Request(pending, active));
            }
            return Task.FromResult(false);
        }

        public override bool Ready(Feature f)
        {
            return Connected && !stopping && f.game == Id && VictoriaActions.Known(f.id) &&
                (f.id != "V3_interests" || widget.HasRegions);
        }

        public override bool Enabled(Feature f)
        {
            return Connected && active.Contains(f.id);
        }

        public override decimal? Current(Feature f)
        {
            if (!Connected) return null;
            if (f.id == "V3_gold") return current.Gold;
            if (f.id == "V3_investment") return current.Investment;
            return null;
        }

        public override string Hint(Feature f)
        {
            return VictoriaActions.Explanation(f.id);
        }

        public override string UnavailableReason(Feature f)
        {
            return f.id == "V3_interests" && Connected && !widget.HasRegions
                ? "전략 지역 정보 없음" : null;
        }

        static void CheckResult(string id, decimal value, bool on, VictoriaState before, VictoriaState after)
        {
            if (id == "V3_health" && after.Protected != on ||
                Array.IndexOf(VictoriaActions.Speeds, id) >= 0 && after.Accelerated(id) != on ||
                id == "V3_infamy" && after.Infamy != 0 ||
                id == "V3_supply" && after.Ships < before.Ships + 10 ||
                id == "V3_refill" && on && after.Gold < after.Limit)
                throw new InvalidOperationException("게임에서 적용 결과를 확인하지 못했습니다.");
            if (VictoriaActions.Amount(id))
            {
                int actual = id == "V3_gold" ? after.Gold : after.Investment;
                if (actual != value)
                    throw new InvalidOperationException("현재 금액 " + actual.ToString("N0", CultureInfo.InvariantCulture) +
                        " · 게임을 일시 정지하고 다시 확인하세요.");
            }
        }

        public override Task ApplyStep(Feature f, bool decrease)
        {
            if (!VictoriaActions.Amount(f.id)) throw new InvalidOperationException("금액 항목을 선택하세요.");
            return ApplyControl(f, null, decrease ? -1 : 1);
        }

        public override Task Apply(Feature f, bool? enabled)
        {
            return ApplyControl(f, enabled, 0);
        }

        async Task ApplyControl(Feature f, bool? enabled, int direction)
        {
            if (!Ready(f) || busy) throw new InvalidOperationException("게임 연결 상태를 확인하세요.");
            bool wasOn = active.Contains(f.id);
            bool on = f.kind == "toggle" ? enabled ?? !wasOn : !wasOn;
            if (f.kind == "toggle" && wasOn == on) return;
            bool stateful = VictoriaActions.Daily(f.id) || VictoriaActions.Switches.ContainsKey(f.id);
            var next = new HashSet<string>(active, StringComparer.Ordinal);
            if (stateful)
            {
                if (on) next.Add(f.id);
                else next.Remove(f.id);
            }
            decimal value = f.value;
            if (VictoriaActions.Amount(f.id) && (value < f.min || value > f.max || Decimal.Truncate(value) != value))
                throw new InvalidOperationException("허용 범위의 정수를 입력하세요.");
            Check();
            pending = null;
            busy = true;
            EmitState();
            bool awaiting = false;
            try
            {
                if (VictoriaActions.Amount(f.id) || f.id == "V3_supply")
                {
                    // Base paired keys on the live balance, even when the UI
                    // last saw zero and the player pressed decrease.
                    awaiting = true;
                    await Refresh(CancellationToken.None);
                    awaiting = false;
                    if (stopping) throw new OperationCanceledException();
                    if (direction != 0)
                    {
                        value = Math.Max(f.min, Math.Min(f.max, Current(f).Value + f.step * direction));
                        f.value = value;
                    }
                    if (f.id == "V3_gold" && value > current.Gold && value > current.Limit * 4m)
                        throw new InvalidOperationException("현재 국가의 설정 가능 금액은 " +
                            (current.Limit * 4m).ToString("N0", CultureInfo.InvariantCulture) + "까지입니다.");
                }
                var before = current;
                string nonce = VictoriaWidget.Nonce();
                awaiting = true;
                profile.Publish(widget.Request(nonce, next, f.id, value));
                if (await Receive(nonce, CancellationToken.None) != "")
                    throw new InvalidOperationException("게임 요청을 확인하지 못했습니다.");
                active = next;
                if (stopping) throw new OperationCanceledException();
                // Replace the one-shot request with a passive, guarded widget.
                await Refresh(CancellationToken.None);
                // A failed modifier readback must not leave a phantom switch on.
                awaiting = Array.IndexOf(VictoriaActions.Speeds, f.id) >= 0;
                CheckResult(f.id, value, on, before, current);
                awaiting = false;
                Notice(f.label, stateful ? (on ? "켜짐" : "꺼짐") : "적용 완료", false);
            }
            catch
            {
                if (awaiting) Disconnect();
                throw;
            }
            finally
            {
                busy = false;
                EmitState();
            }
        }

        public override void Cancel() { stopping = true; }

        bool Running()
        {
            try
            {
                using (var game = Process.GetProcessById(processId))
                    return game.StartTime.ToUniversalTime() == started && !game.HasExited;
            }
            catch (ArgumentException) { return false; }
            catch (InvalidOperationException) { return false; }
        }

        public override void Disconnect()
        {
            if (lease == null) return;
            try
            {
                if (Connected && profile.Installed && Running() && profile.Reply(widget.Lost) == null)
                {
                    string marker = VictoriaWidget.Nonce();
                    profile.Publish(widget.Close(marker, active));
                    var clock = Stopwatch.StartNew();
                    // A weekly tick can delay the file watcher for several seconds.
                    // Wait for this one cleanup using the normal request budget.
                    while (profile.Reply(marker) == null && profile.Reply(widget.Lost) == null &&
                        clock.ElapsedMilliseconds < timeout)
                        Thread.Sleep(30);
                    if (profile.Reply(marker) == null && profile.Reply(widget.Lost) == null)
                    {
                        // Retain this guarded cleanup until the game processes it.
                        // It cannot fire in any other campaign or future process.
                        if (active.Count > 0)
                            Notice("연결 해제", "게임의 응답이 늦어 해제 결과를 확인하지 못했습니다.", true);
                        return;
                    }
                }
                if (profile.Installed) profile.Publish(VictoriaWidget.Idle);
            }
            catch (Exception e)
            {
                Log("Victoria 3 disconnect: " + e.GetType().Name);
                if (active.Count > 0) Notice("연결 해제", "게임에서 지속 효과를 확인하세요.", true);
            }
            finally
            {
                pending = null;
                current = null;
                country = "";
                active.Clear();
                widget = null;
                lease.Dispose();
                lease = null;
            }
        }
    }
}
