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

        public override string UnavailableReason(Feature feature)
        {
            lock (gate)
                return session != null && !session.Playing && feature.id != "originite"
                    ? "캠페인 시작 후 사용 가능" : null;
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
                case "base_hp": return "기지 체력 유지";
                case "ally_hp": return "아군 체력 최대로 회복";
                case "god_mode": return "아군 피해 차단";
                case "spins": return "현재 웨이브의 남은 스핀 보충";
                case "nudge": return "사용한 넛지 복구";
                case "fast_core": return "스핀 1회 후 코어 선택";
                case "win": return "스핀 당첨 확률 최대화";
                case "jackpot": return "아홉 칸을 같은 심볼로 통일";
                case "free_spin": return "스핀 골드 소모 제거";
                case "core_reroll": return "코어 새로고침 정수 소모 제거";
                case "shop_reroll": return "상점 새로고침 정수 소모 제거";
                case "coins": return "캠페인 골드 보유량 설정";
                case "jungsu": return "정수 보유량 설정";
                case "originite": return "기원석 보유량 설정";
                case "one_hit": return "적 체력을 1로 설정";
                case "speed": return "전투 배속 설정";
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
