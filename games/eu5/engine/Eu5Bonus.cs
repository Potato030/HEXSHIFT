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
                0.1m, 100m, 500m, 1m, "월간 연구 속도 증가"),
            new Eu5Bonus("institution_growth", "global_institution_growth_modifier", "receiving_knowledge_sharing",
                0.1m, 100m, 500m, 1m, "전파 가능한 지점의 제도 성장 가속"),
            new Eu5Bonus("literacy_gain", "global_monthly_literacy", "community_schools",
                0.1m, 100m, 10m, 0.1m, "월간 문해력 증가량 상향"),
            new Eu5Bonus("monthly_control", "global_monthly_control", "parl_monastery_network_mod",
                0.01m, 100m, 10m, 0.1m, "월간 지배도 회복량 증가"),
            new Eu5Bonus("control_cap", "global_max_control", "yua_purge_of_han_bureaucrats",
                -0.1m, 100m, 200m, 1m, "선택한 범위의 지배도 상한 증가"),
            new Eu5Bonus("integration_rate", "global_integration_speed_modifier", "sicily_in_safe_hands",
                0.2m, 100m, 500m, 1m, "영토 편입 속도 증가"),
            new Eu5Bonus("estate_equilibrium", "global_estate_target_satisfaction", "appeased_estates",
                0.025m, 100m, 100m, 1m, "계층 만족도 목표치 증가"),
            new Eu5Bonus("material_output", "global_raw_material_output", "sublimis_deus_not_enforced",
                0.05m, 100m, 500m, 1m, "원재료 생산량 증가"),
            new Eu5Bonus("production_efficiency", "global_production_efficiency", "production_improvements",
                0.025m, 100m, 500m, 1m, "생산 효율 증가"),
            new Eu5Bonus("merchant_capacity", "global_merchant_capacity_modifier", "more_merchants",
                0.05m, 100m, 500m, 1m, "상인 교역 역량 증가"),
            new Eu5Bonus("diplomatic_capacity", "diplomatic_capacity", "diplomatic_moves",
                1m, 1m, 20m, 1m, "외교 관계 수용 한도 증가"),
            new Eu5Bonus("land_speed", "army_movement_speed", "hindu_surya",
                0.1m, 100m, 300m, 1m, "지상군 이동 속도 증가"),
            new Eu5Bonus("siege_ability", "siege_ability", "parl_siege_engineers_mod",
                0.05m, 100m, 300m, 1m, "공성전 능력 증가"),
            new Eu5Bonus("military_tactics", "military_tactics", "to_the_last_man",
                0.1m, 1m, 5m, 0.1m, "부대 군사 전술 수치 증가"),
            new Eu5Bonus("ship_speed", "ship_build_speed", "ship_building_boom",
                0.1m, 100m, 500m, 1m, "함선 건조 속도 증가")
        }.ToDictionary(x => x.Id, StringComparer.Ordinal);
    }
}
