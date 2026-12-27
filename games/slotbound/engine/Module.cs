using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using HEXSHIFT.Engine.Slotbound;

namespace HEXSHIFT.Engine
{
    sealed class SlotboundModule : GameModule
    {
        readonly object gate = new object();
        SlotCampaign session;
        Timer timer;
        string fault;
        public override string Id { get { return "slotbound"; } }
        public override bool Connected { get { lock (gate) return session != null; } }
        public override string Status
        {
            get
            {
                lock (gate)
                    return session == null ? base.Status : session.Playing ? "캠페인 연결됨" : "연결됨 · 캠페인 대기";
            }
        }

        public override bool WaitingForGame(string reason)
        {
            return reason == SlotReader.Loading;
        }

        public override async Task Connect(Process process, string path, CancellationToken cancellation)
        {
            Disconnect();
            var result = await Task.Run(() =>
            {
                var build = new SlotboundBuild(process, path, cancellation);
                try { return new SlotCampaign(build, cancellation, data); }
                catch { build.Dispose(); throw; }
            }, cancellation);
            lock (gate)
            {
                if (cancellation.IsCancellationRequested)
                {
                    result.Dispose();
                    cancellation.ThrowIfCancellationRequested();
                }
                session = result;
                fault = null;
                country = "Slotbound";
                timer = new Timer(Pulse, result, Timeout.Infinite, Timeout.Infinite);
            }
        }

        void Pulse(object expected)
        {
            lock (gate)
            {
                if (session != expected || !session.Running || fault != null) return;
                try
                {
                    session.Tick();
                    timer.Change(session.NextDelay, Timeout.Infinite);
                }
                catch (Exception e)
                {
                    fault = e.Message;
                }
            }
        }

        public override void Check()
        {
            lock (gate)
            {
                if (fault != null) throw new InvalidOperationException(fault);
                if (session != null && session.Failure != null) throw new InvalidOperationException(session.Failure);
                if (session != null && !session.Running) session.Tick();
            }
        }

        public override bool Ready(Feature feature)
        {
            lock (gate) return fault == null && session != null && session.Ready(feature.id);
        }

        public override bool Enabled(Feature feature)
        {
            lock (gate) return session != null && session.Enabled(feature.id);
        }

        public override decimal? Current(Feature feature)
        {
            lock (gate) return session == null || session.WaitingForState || fault != null ? null : session.Current(feature.id);
        }

        public override decimal AppliedValue(Feature feature)
        {
            lock (gate) return session != null && feature.id == "speed" ? (decimal)session.Speed : feature.value;
        }

        public override string Hint(Feature feature)
        {
            switch (feature.id)
            {
                case "base_hp": return "현재 캠페인의 기지 체력을 유지합니다.";
                case "ally_hp": return "전투 중 아군의 체력을 최대치까지 회복합니다.";
                case "god_mode": return "전투 중 아군을 피해로부터 보호합니다.";
                case "spins": return "현재 웨이브의 남은 스핀을 보충합니다.";
                case "nudge": return "한 번 사용한 넛지를 다시 쓸 수 있습니다.";
                case "fast_core": return "다음 코어 선택까지 남은 스핀을 한 번으로 줄입니다.";
                case "win": return "스핀 당첨 확률을 최대로 설정합니다.";
                case "jackpot": return "아홉 칸에 같은 심볼이 나오도록 설정합니다.";
                case "free_spin": return "골드를 소모하지 않고 스핀합니다.";
                case "core_reroll": return "코어 선택지 새로고침에 정수를 소모하지 않습니다.";
                case "shop_reroll": return "상점 새로고침에 정수를 소모하지 않습니다.";
                case "coins": return "현재 캠페인의 골드를 입력한 값으로 변경합니다.";
                case "jungsu": return "현재 캠페인의 정수를 입력한 값으로 변경합니다.";
                case "originite": return "업그레이드에 쓰는 기원석의 보유량을 변경합니다.";
                case "one_hit": return "적의 체력을 1로 낮춰 한 번의 공격으로 처치합니다.";
                case "speed": return "전투 배속을 조절합니다.";
                default: return "";
            }
        }

        public override Task Apply(Feature feature, bool? enabled)
        {
            lock (gate)
            {
                if (session == null || fault != null) throw new InvalidOperationException("Slotbound에 다시 연결하세요.");
                try { session.Apply(feature.id, enabled, feature.value); }
                finally
                {
                    fault = session.Failure;
                    timer.Change(fault == null && session.Running ? session.NextDelay : Timeout.Infinite, Timeout.Infinite);
                }
            }
            Notice(feature.label, Enabled(feature) ? "켜짐" : feature.kind == "number" ? "적용됨" : "꺼짐", false);
            return Task.FromResult(true);
        }

        public override void Disconnect()
        {
            lock (gate)
            {
                if (timer != null) timer.Dispose();
                timer = null;
                var old = session;
                session = null;
                fault = null;
                country = "";
                if (old != null)
                {
                    try { old.Dispose(); }
                    catch (Exception e) { Log("Slotbound 종료 중 복원 실패 · " + e.Message); }
                }
            }
        }
    }
}
