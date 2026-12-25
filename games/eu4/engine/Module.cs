using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using HEXSHIFT.Trainer;

namespace HEXSHIFT.Engine
{
    sealed partial class Eu4Module : GameModule
    {
        readonly NativeActionClient native = new NativeActionClient();
        long sessionTicks;
        public override string Id
        {
            get
            {
                return "eu4";
            }
        }

        public override bool Connected
        {
            get
            {
                return eu4Pid != 0;
            }
        }

        public override string Status
        {
            get
            {
                return Connected ? "국가 수치 직접 연결" : "EU4 실행 중 · 연결 대기";
            }
        }

        public override bool Ready(Feature f)
        {
            return Connected;
        }

        public override void Check()
        {
            if (eu4Data != null)
                eu4Data.Check(eu4Player, country);
        }

        public override void Cancel()
        {
            if (officerRequest != null)
                officerRequest.Cancel();
            native.CancelPending();
        }

        int eu4Pid;
        long eu4Player;
        Eu4Data eu4Data;
        public override string Hint(Feature f)
        {
            if (IsOfficer(f.id))
                return OfficerHint(f.id);
            if (f.id == "EU4_pp")
                return "현재 값에 더합니다 (0~100). 게임이 세력 투사를 다시 계산하면 바뀔 수 있습니다.";
            string unit = f.id == "EU4_manpower" ? "1 = 1,000명" : f.id == "EU4_sailors" ? "1 = 1명 · 현재 선원 수에 더할 값" : Eu4Data.Resource(f.id).Absolute ? "최종 수치 설정" : "현재 수치에 더할 값";
            return unit + " · 비철인 싱글플레이 전용";
        }

        public override void Disconnect()
        {
            if (officerRequest != null)
                officerRequest.Cancel();
            if (eu4Data != null)
            {
                eu4Data.Dispose();
                eu4Data = null;
                country = "";
            }

            eu4Pid = 0;
            eu4Player = 0;
        }

        public override Task Connect(Process selected, string path, CancellationToken cancellation)
        {
            Disconnect();
            var data = new Eu4Data(selected, true);
            try
            {
                string tag;
                long player = data.Player(out tag);
                data.Check(player, tag);
                sessionTicks = selected.StartTime.ToUniversalTime().Ticks;
                eu4Player = player;
                country = tag;
                eu4Pid = selected.Id;
                eu4Data = data;
                Check();
                return Task.FromResult(true);
            }
            catch
            {
                if (eu4Data == data)
                    Disconnect();
                else
                    data.Dispose();
                throw;
            }
        }

        public override decimal? Current(Feature f)
        {
            if (eu4Data == null || IsOfficer(f.id))
                return null;
            var field = Eu4Data.Resource(f.id);
            try
            {
                return field.Display(eu4Data.Value(eu4Player + field.Offset));
            }
            catch (InvalidOperationException)
            {
                return null;
            }
        }

        public override async Task Apply(Feature f, bool? enabled)
        {
            if (!Connected || eu4Data == null)
                throw new InvalidOperationException("EU4 비철인 싱글플레이에 먼저 연결하세요.");
            if (IsOfficer(f.id))
            {
                await Recruit(f);
                return;
            }

            if (f.value < f.min || f.value > f.max)
                throw new ArgumentOutOfRangeException("value");
            string result = eu4Data.Change(eu4Player, country, f.id, f.value);
            Notice(f.label, result, false);
        }

        public override bool WaitingForGame(string reason)
        {
            switch (reason)
            {
                case "EU4 국가 정보를 읽지 못했습니다. 저장 게임을 불러온 뒤 다시 연결하세요.":
                case "EU4 국가 목록을 확인할 수 없습니다.":
                case "플레이 국가를 찾지 못했습니다.":
                    return true;
                default:
                    return false;
            }
        }
    }
}
