using System;
using System.Collections.Generic;
using System.Globalization;

namespace HEXSHIFT.Engine.Victoria3
{
    // Commands are compiled in. No label, save name or arbitrary renderer text
    // is ever passed to the console. These switches last for the game session.
    static class VictoriaActions
    {
        internal static readonly Dictionary<string, string> Switches =
            new Dictionary<string, string>(StringComparer.Ordinal) {
                { "V3_yesmen", "yesmen" },
                { "V3_retool", "disable_retooling" },
                { "V3_battle", "fastbattle" },
                { "V3_build", "fastbuild" },
                { "V3_ships", "fastbuildships" },
                { "V3_civil_war", "fastcivilwars" },
                { "V3_colonize", "fastcolonize" },
                { "V3_enact", "fastenact" },
                { "V3_hire", "fasthire" },
                { "V3_incorporate", "fastincorporate" },
                { "V3_institutions", "fastinstitutions" },
                { "V3_interests", "fastinvolvement" },
                { "V3_mobilize", "fastmobilize" },
                { "V3_movements", "fastmovements" },
                { "V3_secret_goals", "fastsecretgoals" },
                { "V3_travels", "fasttravels" },
                { "V3_no_revolution", "norevolution" },
                { "V3_no_secession", "nosecession" },
                { "V3_no_shortages", "noshortages" }
            };

        internal static bool Daily(string id)
        {
            return id == "V3_health" || id == "V3_refill" || id == "V3_revolution" || id == "V3_research";
        }

        internal static bool Amount(string id)
        {
            return id == "V3_gold" || id == "V3_investment";
        }

        internal static bool Known(string id)
        {
            return id != null && (Switches.ContainsKey(id) || Daily(id) || Amount(id) ||
                id == "V3_infamy" || id == "V3_supply" || id == "V3_all_research");
        }

        internal static string Command(string id)
        {
            string command;
            if (Switches.TryGetValue(id, out command)) return command;
            if (id == "V3_supply") return "add_supply_ships 10";
            if (id == "V3_all_research") return "research 5";
            return null;
        }

        internal static string Explanation(string id)
        {
            switch (id)
            {
                case "V3_health": return "플레이어 부대의 사기를 매일 회복하고 소모와 전투 손실을 줄입니다.";
                case "V3_gold": return "양수를 입력하면 부채를 먼저 갚고 금을 입력한 금액으로 맞춥니다. 한도의 4배까지 늘릴 수 있습니다.";
                case "V3_investment": return "투자 풀을 입력한 금액으로 맞춥니다.";
                case "V3_refill": return "부채를 갚고 금 보유량이 한도보다 낮으면 매일 채웁니다.";
                case "V3_supply": return "현재 국가의 보급선에 10척을 추가합니다.";
                case "V3_infamy": return "외교 악명을 0으로 초기화합니다. 위신은 유지됩니다.";
                case "V3_all_research": return "현재 국가의 5시대까지 모든 기술을 연구합니다.";
                case "V3_revolution": return "현재 국가에서 진행 중인 혁명을 가속합니다. 다시 누르면 중지합니다.";
                case "V3_research": return "내 국가에서 선택한 기술을 완료합니다. 이후 선택한 기술은 다음 날 완료됩니다.";
                case "V3_yesmen": return "내가 제안하는 외교 거래를 AI가 수락합니다. 이미 열어 둔 제안은 다시 여세요.";
                case "V3_no_revolution": return "진행 중인 혁명의 발발을 막습니다. 진행률은 99%까지 오를 수 있습니다.";
                case "V3_no_secession": return "분리 독립 운동이 발발하지 않도록 합니다. 진행률은 99%까지 오를 수 있습니다.";
                case "V3_civil_war": return "혁명과 분리 독립 운동의 내전 진행을 가속합니다.";
                case "V3_retool": return "생산 방식 변경에 따른 재편 시간을 없앱니다. 기본 재편 기간이 0주이면 차이가 없습니다.";
                case "V3_secret_goals": return "AI 국가의 외교 비밀 목표 재평가를 가속하는 게임 설정입니다.";
                case "V3_interests": return "각 전략 지역의 이해관계 수치를 목표치로 빠르게 조정합니다.";
                case "V3_enact": return "법 제정을 가속합니다. 다시 누르면 해제합니다.";
                case "V3_movements": return "부대 이동을 가속합니다. 다시 누르면 해제합니다.";
                case "V3_travels": return "여행 시간을 단축합니다. 다시 누르면 해제합니다.";
                default: return Switches.ContainsKey(id) ? "다시 누르면 해제합니다." : "";
            }
        }
    }

    sealed class VictoriaState
    {
        internal int CountryId, Gold, Investment, Limit, Infamy, Ships;
        internal string Tag;
        internal bool Protected;

        static int Integer(string value)
        {
            int result;
            if (!Int32.TryParse(value, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out result))
                throw new InvalidOperationException("게임 수치를 읽지 못했습니다.");
            return result;
        }

        internal static VictoriaState Parse(string reply)
        {
            var fields = reply.Split('_');
            if (fields.Length != 9 || fields[0] != "" ||
                !System.Text.RegularExpressions.Regex.IsMatch(fields[2], @"\A[A-Za-z0-9]{1,16}\z") ||
                (fields[8] != "0" && fields[8] != "1"))
                throw new InvalidOperationException("연동 응답의 형식을 확인하세요.");
            var state = new VictoriaState {
                CountryId = Integer(fields[1]), Tag = fields[2],
                Gold = Integer(fields[3]), Investment = Integer(fields[4]),
                Limit = Integer(fields[5]), Infamy = Integer(fields[6]),
                Ships = Integer(fields[7]), Protected = fields[8] == "1"
            };
            if (state.CountryId < 0 || state.Limit <= 0 || state.Ships < 0)
                throw new InvalidOperationException("선택한 국가를 확인하세요.");
            return state;
        }
    }
}
