using System;
using System.Collections.Generic;
using System.Linq;

namespace HEXSHIFT.Engine.Eu5
{
    // Stock EU5 country modifiers. Each entry changes one verified field.
    internal sealed class Eu5Bonus
    {
        internal readonly string Id, Field, Key, Hint;
        internal readonly decimal Coefficient, Unit, Maximum, Step;

        Eu5Bonus(string id, string field, string key, decimal coefficient, decimal unit,
            decimal maximum, decimal step, string hint)
        {
            Id = id;
            Field = field;
            Key = key;
            Coefficient = coefficient;
            Unit = unit;
            Maximum = maximum;
            Step = step;
            Hint = hint;
        }

        internal decimal Scale(decimal input)
        {
            if (input < 0 || input > Maximum || input % Step != 0)
                throw new ArgumentException(Step + " 단위로 입력하세요.");
            return input / Unit;
        }

        internal Eu5Stock.Part Part(decimal amount)
        {
            decimal size = amount / Coefficient;
            if (size * Coefficient != amount || Decimal.Round(size, 5) != size)
                throw new ArgumentException("보정 크기를 확인하세요.");
            return new Eu5Stock.Part(Key, size);
        }

        internal static readonly Dictionary<string, Eu5Bonus> ById = new[] {
            new Eu5Bonus("research_rate", "research_speed_modifier", "baha_al_din_al_amili",
                0.1m, 100m, 500m, 1m, "자국의 월간 연구 진행도를 높입니다."),
            new Eu5Bonus("institution_growth", "global_institution_growth_modifier", "receiving_knowledge_sharing",
                0.1m, 100m, 500m, 1m, "전파 조건이 갖춰진 자국 지점에서 제도 성장을 높입니다."),
            new Eu5Bonus("literacy_gain", "global_monthly_literacy", "community_schools",
                0.1m, 100m, 10m, 0.1m, "최대 문해력 이내에서 자국의 월간 문해력 증가량을 높입니다."),
            new Eu5Bonus("monthly_control", "global_monthly_control", "parl_monastery_network_mod",
                0.01m, 100m, 10m, 0.1m, "현지 최대 지배까지 자국 지점의 지배도 회복을 높입니다."),
            new Eu5Bonus("control_cap", "global_max_control", "yua_purge_of_han_bureaucrats",
                -0.1m, 100m, 200m, 1m, "선택한 자국 지점 한 곳 또는 국가 전체의 상한을 높입니다. 다른 지점으로 옮기려면 먼저 끄세요. 현재 수치는 지배도 회복으로 올립니다."),
            new Eu5Bonus("integration_rate", "global_integration_speed_modifier", "sicily_in_safe_hands",
                0.2m, 100m, 500m, 1m, "새 영토를 자국에 편입하는 속도를 높입니다."),
            new Eu5Bonus("estate_equilibrium", "global_estate_target_satisfaction", "appeased_estates",
                0.025m, 100m, 100m, 1m, "자국 계층의 만족도 목표치를 높입니다."),
            new Eu5Bonus("material_output", "global_raw_material_output", "sublimis_deus_not_enforced",
                0.05m, 100m, 500m, 1m, "자국의 원재료 생산량을 높입니다."),
            new Eu5Bonus("production_efficiency", "global_production_efficiency", "production_improvements",
                0.025m, 100m, 500m, 1m, "자국의 생산 효율을 높입니다."),
            new Eu5Bonus("merchant_capacity", "global_merchant_capacity_modifier", "more_merchants",
                0.05m, 100m, 500m, 1m, "자국 상인이 사용할 수 있는 교역 역량을 높입니다."),
            new Eu5Bonus("diplomatic_capacity", "diplomatic_capacity", "diplomatic_moves",
                1m, 1m, 20m, 1m, "자국의 외교 관계 수용 역량을 높입니다."),
            new Eu5Bonus("land_speed", "army_movement_speed", "hindu_surya",
                0.1m, 100m, 300m, 1m, "자국 지상군의 이동 속도를 높입니다."),
            new Eu5Bonus("siege_ability", "siege_ability", "parl_siege_engineers_mod",
                0.05m, 100m, 300m, 1m, "자국의 공성전 능력을 높입니다."),
            new Eu5Bonus("military_tactics", "military_tactics", "to_the_last_man",
                0.1m, 1m, 5m, 0.1m, "자국 부대의 군사 전술 수치를 높입니다."),
            new Eu5Bonus("ship_speed", "ship_build_speed", "ship_building_boom",
                0.1m, 100m, 500m, 1m, "자국에서 건조하는 함선의 조선 속도를 높입니다.")
        }.ToDictionary(x => x.Id, StringComparer.Ordinal);
    }
}
