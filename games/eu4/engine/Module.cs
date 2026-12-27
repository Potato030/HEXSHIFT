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
            if (IsOfficer(f.id)) return f.label;
            if (f.id == "EU4_manpower") return "인력 추가 (천 명 단위)";
            if (f.id == "EU4_pp") return "세력 투사 추가 (최대 100)";
            return f.label + (Eu4Data.Resource(f.id).Absolute ? " 설정" : " 추가");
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
                throw new InvalidOperationException("EU4에 먼저 연결하세요.");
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
    }
}
