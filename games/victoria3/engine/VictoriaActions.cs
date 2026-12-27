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
                { "V3_battle", "fastbattle" },
                { "V3_colonize", "fastcolonize" },
                { "V3_hire", "fasthire" },
                { "V3_secret_goals", "fastsecretgoals" },
                { "V3_travels", "fasttravels" },
                { "V3_no_revolution", "norevolution" },
                { "V3_no_secession", "nosecession" },
                { "V3_no_shortages", "noshortages" }
            };

        // Order is shared by the game-side readback and the response parser.
        internal static readonly string[] Speeds = {
            "V3_build", "V3_ships", "V3_enact", "V3_incorporate", "V3_institutions", "V3_movements"
        };

        internal static bool Daily(string id)
        {
            return id == "V3_health" || id == "V3_refill" || id == "V3_revolution" || id == "V3_research" ||
                id == "V3_civil_war" || id == "V3_interests" || id == "V3_mobilize" ||
                Array.IndexOf(Speeds, id) >= 0;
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
                case "V3_health": return "부대 사기 회복 및 전투·소모 손실 감소";
                case "V3_gold": return "금 보유량 설정 (부채 우선 상환·한도 4배)";
                case "V3_investment": return "투자 풀 금액 설정";
                case "V3_refill": return "부채 상환 후 금 보유 한도까지 보충";
                case "V3_supply": return "보급선 10척 추가";
                case "V3_infamy": return "외교 악명 0으로 초기화";
                case "V3_all_research": return "5시대까지 모든 기술 연구 완료";
                case "V3_revolution": return "진행 중인 혁명 가속";
                case "V3_research": return "선택한 기술 연구 완료";
                case "V3_yesmen": return "AI가 내 외교 제안을 수락";
                case "V3_no_revolution": return "혁명 발발 방지";
                case "V3_no_secession": return "분리 독립 운동 발발 방지";
                case "V3_build": return "건설량과 주간 진척 한도 증가";
                case "V3_ships": return "군함 건조 가속 (보급선 제외)";
                case "V3_civil_war": return "혁명·분리 독립 운동 가속";
                case "V3_incorporate": return "주 편입 가속";
                case "V3_institutions": return "제도 단계 변경 가속";
                case "V3_mobilize": return "동원 명령을 받은 육군 동원 완료";
                case "V3_secret_goals": return "AI 외교 비밀 목표 재평가 가속";
                case "V3_interests": return "전략 지역별 관여도를 목표치로 설정";
                case "V3_enact": return "법 제정 단계 가속";
                case "V3_movements": return "육군·함대 이동 속도 증가";
                case "V3_travels": return "인물 여행 시간 단축";
                case "V3_battle": return "전투 진행 가속";
                case "V3_colonize": return "식민지화 가속";
                case "V3_hire": return "고용 속도 증가";
                case "V3_no_shortages": return "물자 부족 해소";
                default: return "";
            }
        }
    }

    sealed class VictoriaState
    {
        internal int CountryId, Gold, Investment, Limit, Infamy, Ships;
        internal string Tag;
        string modifiers;
        internal bool Protected { get { return modifiers[0] == '1'; } }
        internal bool Accelerated(string id)
        {
            int index = Array.IndexOf(VictoriaActions.Speeds, id);
            return index >= 0 && modifiers[index + 1] == '1';
        }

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
                fields[8].Length != 1 + VictoriaActions.Speeds.Length ||
                fields[8].Trim('0', '1').Length != 0)
                throw new InvalidOperationException("연동 응답의 형식을 확인하세요.");
            var state = new VictoriaState {
                CountryId = Integer(fields[1]), Tag = fields[2],
                Gold = Integer(fields[3]), Investment = Integer(fields[4]),
                Limit = Integer(fields[5]), Infamy = Integer(fields[6]),
                Ships = Integer(fields[7]), modifiers = fields[8]
            };
            if (state.CountryId < 0 || state.Limit <= 0 || state.Ships < 0)
                throw new InvalidOperationException("선택한 국가를 확인하세요.");
            return state;
        }
    }
}
