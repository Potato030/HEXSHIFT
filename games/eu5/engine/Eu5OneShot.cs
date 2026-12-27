using System;
using System.Collections.Generic;
using System.Linq;

namespace HEXSHIFT.Engine.Eu5
{
    // Fixed script vocabulary only. The UI supplies a number and, where relevant,
    // an index into a compiled list. Never evaluate a target name from a request.
    internal sealed class Eu5OneShot
    {
        internal readonly string Id, Hint;
        internal readonly decimal Step, Maximum;
        internal readonly bool Percentage;
        static readonly string[] Estates = { "nobles_estate", "clergy_estate", "burghers_estate", "peasants_estate" };
        static readonly string[] Institutions = {
            "feudalism",
            "legalism",
            "meritocracy",
            "renaissance",
            "banking",
            "professional_armies",
            "new_world",
            "printing_press",
            "pike_and_shot",
            "confessionalism",
            "global_trade",
            "artillery_institution",
            "manufactories",
            "scientific_revolution",
            "military_revolution",
            "enlightenment",
            "industrialization",
            "levee_en_masse"
        };

        Eu5OneShot(string id, decimal step, decimal max, bool percentage, string hint)
        {
            Id = id;
            Step = step;
            Maximum = max;
            Percentage = percentage;
            Hint = hint;
        }

        internal static readonly Dictionary<string, Eu5OneShot> ById = new[] {
            new Eu5OneShot("research_progress", 0.1m, 50m, false,
                "현재 연구에 진행도를 더합니다. 완료되거나 연구가 바뀌면 새 연구의 진척도를 확인하세요."),
            new Eu5OneShot("institution_progress", 0.1m, 50m, false,
                "이미 등장한 제도를 수도에 전파합니다. 자동은 아직 없는 제도 중 위에서부터 하나를 선택합니다."),
            new Eu5OneShot("raise_control", 0.1m, 100m, true,
                "지도에서 선택은 게임에서 열어 둔 자국 지점 한 곳에 적용합니다. 자동은 상한까지 가장 많이 남은 곳을 고릅니다."),
            new Eu5OneShot("capital_development", 0.01m, 20m, false,
                "자국이 통제하는 수도의 개발도를 높입니다."),
            new Eu5OneShot("capital_prosperity", 1m, 100m, true,
                "자국이 통제하는 수도의 번영을 회복합니다."),
            new Eu5OneShot("integration_progress", 0.1m, 50m, false,
                "직접 소유·통제하고 병합 중인 지점 중 진척도가 가장 높은 한 곳에 적용합니다."),
            new Eu5OneShot("estate_satisfaction", 0.1m, 100m, true,
                "자국에서 선택한 계층의 현재 만족도를 높입니다."),
            new Eu5OneShot("rebel_relief", 0.1m, 100m, true,
                "자국에서 진행도가 가장 높은 반란 하나를 완화합니다. 입력값만큼 낮추되 0 미만으로 내려가지 않습니다."),
            new Eu5OneShot("pop_satisfaction", 1m, 100m, true,
                "수도에서 만족도가 100% 미만인 자국 인구 집단 중 인구가 가장 많은 한 집단에 적용합니다."),
            new Eu5OneShot("diplomats", 1m, 10m, false,
                "자국에 가용 외교관을 더합니다."),
            new Eu5OneShot("ruler_adm", 1m, 99m, false,
                "자국 인물의 행정력을 올립니다. 다른 국가의 통치자·후계자를 겸하면 제외합니다."),
            new Eu5OneShot("ruler_dip", 1m, 99m, false,
                "자국 인물의 외교력을 올립니다. 다른 국가의 통치자·후계자를 겸하면 제외합니다."),
            new Eu5OneShot("ruler_mil", 1m, 99m, false,
                "자국 인물의 군사력을 올립니다. 다른 국가의 통치자·후계자를 겸하면 제외합니다."),
            new Eu5OneShot("reinforce_army", 1m, 100m, true,
                "자국이 소유·지휘하는 정규 연대를 각각 최대 병력의 입력 비율만큼 보충합니다. 전투 중인 부대와 징집군, 용병, 대여군은 제외합니다."),
            new Eu5OneShot("army_experience", 1m, 100m, false,
                "자국이 소유·지휘하는 정규 연대에 적용합니다. 전투 중인 부대와 징집군, 용병, 대여군은 제외합니다.")
        }.ToDictionary(x => x.Id, StringComparer.Ordinal);

        internal int TargetCount
        {
            get
            {
                switch (Id)
                {
                    case "estate_satisfaction": return Estates.Length;
                    case "institution_progress": return Institutions.Length + 1;
                    case "raise_control": return 3;
                    case "ruler_adm":
                    case "ruler_dip":
                    case "ruler_mil": return 2;
                    default: return 0;
                }
            }
        }

        internal decimal Scale(decimal input)
        {
            if (input < Step || input > Maximum || input % Step != 0)
                throw new ArgumentException(Step + " 단위로 입력하세요.");
            return input / (Percentage ? 100m : 1m);
        }

        const string OwnLand = "owner = root controller = root";
        const string Regular = "is_regiment = yes owner = root controller = root is_mercenary = no " +
            "is_levy = no is_condottieri = no is_estate_private_regiment = no";

        static string If(string condition, string yes, string no)
        {
            return "if = { limit = { " + condition + " }\n" + yes + "} else = {\n" + no + "}\n";
        }

        // Only local scopes survive inside the one request. No save-game variables
        // or timers are registered for one-shot actions.
        string Pick(string type, string filter, string order, string body, string empty)
        {
            // An empty ordered iterator leaves an earlier saved scope intact.
            string name = "hs_chosen_" + Id;
            string chosen = "scope:" + name;
            return If("any_" + type + " = { " + filter + " }",
                "ordered_" + type + " = { limit = { " + filter + " } order_by = " + order +
                " max = 1 check_range_bounds = no save_scope_as = " + name + " }\n" +
                If("exists = " + chosen + " " + chosen + " = { " + filter + " }",
                    chosen + " = {\n" + body + "}\n", empty), empty);
        }

        static string Increase(string read, string effect, string amount, Func<string, string> reply,
            string ceiling = null, string option = null)
        {
            string delta = ceiling == null ? amount :
                "{ value = " + ceiling + " subtract = " + read + " max = " + amount + " }";
            if (option != null) delta = "{ type = " + option + " value = " + delta + " }";
            string change = "save_scope_value_as = { name = hs_before value = " + read + " }\n" +
                effect + " = " + delta + "\n" +
                If(read + " > scope:hs_before", reply("applied"), reply("unchanged"));
            return ceiling == null ? change : If(read + " < " + ceiling, change, reply("at_limit"));
        }

        static string ChangeControl(string amount, string success, string failure)
        {
            return "save_scope_value_as = { name = hs_control_expected value = { value = local_control add = " +
                amount + " max = max_control } }\n" +
                "change_control = { value = scope:hs_control_expected subtract = local_control }\n" +
                If("local_control = scope:hs_control_expected", success, failure);
        }

        static string SelectedControl(Eu5Location location, string amount, Func<string, string> reply)
        {
            if (location == null) throw new ArgumentException("게임에서 지점을 선택하세요.");
            string key = "location:" + location.Tag;
            return If("exists = " + key + " " + key + " = { " + OwnLand + " }",
                key + " = {\n" + If("max_control <= 0", reply("no_control_cap"),
                    If("local_control < max_control", ChangeControl(amount, reply("applied"), reply("unchanged")),
                        reply("at_limit"))) + "}\n", reply("foreign_location"));
        }

        string Control(bool conquered, string amount, Func<string, string> reply)
        {
            string land = OwnLand + (conquered ? " integration_level = conquered" : "");
            string eligible = land + " local_control < max_control";
            string empty = If("any_owned_location = { " + land + " max_control <= 0 }",
                reply("no_control_cap"), reply("no_control"));
            if (!conquered)
                return Pick("owned_location", eligible, "{ value = max_control subtract = local_control }",
                    Increase("local_control", "change_control", amount, reply, "max_control"), empty);

            // Each location has its own ceiling. Report once after checking every
            // change, including locations with only a fraction of the input left.
            return "save_scope_value_as = { name = hs_control_done value = 0 }\n" +
                "save_scope_value_as = { name = hs_control_incomplete value = 0 }\n" +
                "every_owned_location = { limit = { " + eligible + " }\n" +
                ChangeControl(amount, "save_scope_value_as = { name = hs_control_done value = 1 }\n",
                    "save_scope_value_as = { name = hs_control_incomplete value = 1 }\n") + "}\n" +
                If("scope:hs_control_incomplete = 1", reply("partial_control"),
                    If("scope:hs_control_done = 1", reply("applied"), empty));
        }

        static string Army(bool experience, string amount, Func<string, string> reply)
        {
            string changed = experience ? "hs_experienced_army" : "hs_reinforced_army";
            string field = experience ? "experience_percentage" : "strength_percentage";
            string check = Regular + (experience ? "" : " subunit_strength_percentage < 1");
            string effect = experience ? "add_subunit_experience = " + amount :
                "add_subunit_strength_percentage = { value = 1 subtract = subunit_strength_percentage max = " + amount + " }";
            return "every_army = { limit = { owner = root in_combat = no " + field +
                " < 1 any_sub_unit = { " + check + " } }\n" +
                " save_scope_value_as = { name = hs_before value = " + field + " }\n" +
                " every_sub_unit = { limit = { " + check + " } " + effect + " }\n" +
                " if = { limit = { " + field + " > scope:hs_before } save_scope_as = " + changed + " }\n}\n" +
                If("exists = scope:" + changed, reply("applied"), reply("no_regiment"));
        }

        static string Character(string role, string ability, string amount, Func<string, string> reply)
        {
            // A personal union or a shared heir must never receive an indirect edit.
            string filter = "exists = " + role + " " + role + ".owner = root NOT = { any_country = { this != root " +
                "OR = { AND = { exists = ruler ruler = root." + role + " } " +
                "AND = { exists = heir heir = root." + role + " } } } }";
            return If(filter, role + " = {\n" + Increase(ability, "add_" + ability, amount, reply, "99") +
                "}\n", reply("no_person"));
        }

        static string Institution(int target, string amount, Func<string, string> reply)
        {
            // Automatic selection follows the same historical order as the list.
            var choices = target == 0 ? Institutions : new[] { Institutions[target - 1] };
            string actions = "";
            foreach (string key in choices)
            {
                string read = "institution_progress:" + key;
                string condition = "institution:" + key + " = { has_spawned = yes } " +
                    "NOT = { has_institution = institution:" + key + " } " + read + " < 100";
                string change = Increase(read, "change_institution_progress", amount, reply, "100", "institution:" + key);
                actions += (actions.Length == 0 ? "if" : "else_if") + " = { limit = { " + condition + " }\n" + change + "}\n";
            }
            return actions + "else = {\n" + reply("no_institution") + "}\n";
        }

        internal string Script(int target, decimal input, Func<string, string> reply, Eu5Location location = null)
        {
            if (target < 0 || target >= Math.Max(1, TargetCount))
                throw new ArgumentException("적용 대상을 확인하세요.");
            string amount = Eu5Stock.Number(Scale(input));
            string body;
            switch (Id)
            {
                case "research_progress":
                    return Increase("research_progress", "add_research_progress", amount, reply);
                case "diplomats":
                    return Increase("num_of_diplomats", "add_diplomats", amount, reply);
                case "estate_satisfaction":
                    string estate = Estates[target];
                    return If("country_has_estate = estate_type:" + estate,
                        Increase("estate_satisfaction:" + estate, "add_estate_satisfaction", amount, reply,
                            "1", "estate_type:" + estate), reply("no_estate"));
                case "ruler_adm":
                case "ruler_dip":
                case "ruler_mil":
                    return Character(target == 0 ? "ruler" : "heir", Id.Substring(6), amount, reply);
                case "reinforce_army":
                case "army_experience":
                    return Army(Id == "army_experience", amount, reply);
                case "rebel_relief":
                    return Pick("rebel", "owner = root rebel_progress > 0", "rebel_progress",
                        "save_scope_value_as = { name = hs_before value = rebel_progress }\n" +
                        "add_rebel_progress = { value = rebel_progress max = " + amount + " multiply = -1 }\n" +
                        If("rebel_progress < scope:hs_before", reply("applied"), reply("unchanged")), reply("no_rebel"));
                case "raise_control":
                    if (target == 2) return SelectedControl(location, amount, reply);
                    return Control(target == 1, amount, reply);
                case "integration_progress":
                    return Pick("owned_location", OwnLand + " is_currently_being_integrated = yes integration_progress < 100",
                        "integration_progress", Increase("integration_progress", "change_integration_progress", amount, reply, "100"),
                        reply("no_integration"));
                case "capital_development":
                    body = Increase("development", "change_development", amount, reply);
                    break;
                case "capital_prosperity":
                    body = Increase("prosperity", "change_prosperity", amount, reply, "1");
                    break;
                case "institution_progress":
                    body = Institution(target, amount, reply);
                    break;
                case "pop_satisfaction":
                    // The first write may refresh a stale population cache. Keep
                    // the displayed goal and only add the remaining positive gap.
                    body = Pick("pop", "owner = root pop_satisfaction < 1", "pop_size",
                        "save_scope_value_as = { name = hs_pop_goal value = { value = pop_satisfaction add = " +
                        amount + " max = 1 } }\nadd_pop_satisfaction = 0\n" +
                        "if = { limit = { pop_satisfaction < scope:hs_pop_goal } " +
                        "add_pop_satisfaction = { value = scope:hs_pop_goal subtract = pop_satisfaction } }\n" +
                        If("pop_satisfaction >= scope:hs_pop_goal", reply("applied"), reply("unchanged")), reply("no_pop"));
                    break;
                default: throw new ArgumentOutOfRangeException("Id");
            }
            return If("exists = capital capital = { " + OwnLand + " }", "capital = {\n" + body + "}\n", reply("no_capital"));
        }
    }
}
