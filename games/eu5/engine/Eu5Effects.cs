using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace HEXSHIFT.Engine.Eu5
{
    // EU5's "run" reader is scoped to Documents/run. No executable or
    // arbitrary console text is accepted from the renderer.
    internal static class Eu5Effects
    {
        internal const string Guard = "is_human = yes is_ai = no is_multiplayer_session = no has_multiple_players = no ironman = no";
        static readonly string[] Original = {
            "A10", "A11", "A12", "A13", "A14", "A15", "A16", "A17", "A18", "A19", "A20", "B6", "court_999", "B8"
        };
        internal static readonly string[] Ids = Original.Concat(Eu5Bonus.ById.Keys).Concat(Eu5OneShot.ById.Keys).ToArray();
        internal static bool Extended(string id) { return Eu5Bonus.ById.ContainsKey(id) || Eu5OneShot.ById.ContainsKey(id); }
        internal static bool Supports(string id) { return Array.IndexOf(Original, id) >= 0 || Extended(id); }
        internal static bool IsStat(string id) { return Eu5Stock.IsModifier(id); }

        internal static decimal Scale(string id, decimal value)
        {
            if (!Supports(id)) throw new ArgumentOutOfRangeException("id");
            Eu5Bonus bonus;
            if (Eu5Bonus.ById.TryGetValue(id, out bonus)) return bonus.Scale(value);
            Eu5OneShot shot;
            if (Eu5OneShot.ById.TryGetValue(id, out shot)) return shot.Scale(value);
            decimal min = id == "A19" || id == "A20" ? -90 : 0;
            decimal max = id == "A16" ? 100000 : id == "A13" ? 10 : id == "A11" ? 100 :
                id == "B8" ? 10000 : IsStat(id) ? 1000 : 1;
            if (value < min || value > max) throw new ArgumentOutOfRangeException("value");
            decimal result = value / (id == "A16" || id == "B8" ? 1m : IsStat(id) || id == "A11" ? 100m : 1m);
            if (decimal.Round(result, 5) != result) throw new ArgumentException("입력한 값의 소수 자릿수를 줄여 주세요.");
            return result;
        }

        internal static string Country(string tag)
        {
            if (!Regex.IsMatch(tag ?? "", @"\A[A-Za-z0-9_]{2,4}\z"))
                throw new ArgumentException("국가 코드를 확인하세요.");
            return Guard + " tag = " + tag;
        }

        static string Leaders(string unit, string trait)
        {
            string slot = "hs_new_" + trait;
            return "every_" + unit + " = { limit = { has_commander = no }\n" +
                " root = { create_character = { age = 30 mil = 90 trait_category = " + trait + " save_scope_as = " + slot + " } }\n" +
                " if = { limit = { exists = scope:" + slot + " has_commander = no } set_as_commander = scope:" + slot + " }\n}\n";
        }

        static string Supply(string goods, decimal value, Func<string, string> reply)
        {
            if (!ValidGood(goods) || value <= 0) throw new ArgumentException("재화와 수량을 확인하세요.");
            const string own = "location.owner = root root = { NOT = { any_country = { this != root OR = { " +
                "any_market_present_in_country = { this = scope:hs_market } scope:hs_market = { has_merchant = prev } } } } }";
            return "if = { limit = { exists = capital.market exists = goods:" + goods + " }\n" +
                "capital.market = { save_scope_as = hs_market\nif = { limit = { " + own + " }\n" +
                "add_goods_supply = { goods = goods:" + goods + " amount = " + Eu5Stock.Number(value) + " }\n" +
                reply("goods") + "} else = { " + reply("shared") + "} }\n} else = { " + reply("invalid_goods") + "}\n";
        }

        internal static bool ValidGood(string key)
        {
            return Regex.IsMatch(key ?? "", @"\A[a-z][a-z0-9_]{0,47}\z");
        }

        internal static string Repeat(string id, decimal value)
        {
            if (id == "A10") return "every_army = { limit = { morale_percentage < 1 } add_morale = 100 }";
            if (id != "A11" || value <= 0) throw new ArgumentOutOfRangeException("value");
            string amount = Eu5Stock.Number(Scale("A11", value));
            return "every_province = { change_province_food_percentage = " + amount + " } " +
                "every_army = { add_food_percentage = " + amount + " }";
        }

        internal static string Script(string tag, string ticket, string id, decimal value, string goods = null,
            IEnumerable<string> touched = null, int target = 0, string session = null, Eu5Location location = null,
            bool editingSite = false)
        {
            Eu5Widget.CheckTicket(ticket);
            if (id == "control_cap" && target != 0 && target != 1) throw new ArgumentException("보정 범위를 확인하세요.");
            if (location != null && (id != "raise_control" || target != 2) && !(Eu5LocalCap.Selected(id, target) && value > 0))
                throw new ArgumentException("지점 적용 대상을 확인하세요.");
            Func<string, string> receipt = result => "error_log = HX5_" + ticket + "_" + result + "\n";
            string body;
            switch (id)
            {
                case "hello": body = receipt("ready"); break;
                case "pick_location": body = Eu5Location.Lookup(ticket) + receipt("scanned"); break;
                case "control_cap":
                    decimal amount = Scale(id, value);
                    body = target == 0 ? Eu5LocalCap.Action(location, amount, session, receipt, editingSite) :
                        Eu5Stock.Action(id, amount, receipt, session);
                    break;
                case "configure": body = receipt("configured"); break;
                case "release": body = Eu5Stock.Release(receipt, touched ?? new string[0], session); break;
                case "stopped": body = receipt("off"); break;
                case "A10":
                case "A11": body = Repeat(id, value) + "\n" + receipt("on"); break;
                case "court_999":
                    body = "create_character = { age = 30 adm = 99 dip = 99 mil = 99 save_scope_as = hs_court }\n" +
                        "if = { limit = { exists = scope:hs_court } " + receipt("court") + "} else = { " + receipt("unchecked") + "}\n";
                    break;
                case "B6":
                    const string vacancies = "OR = { any_army = { has_commander = no } any_navy = { has_commander = no } }";
                    body = "if = { limit = { " + vacancies + " }\n" + Leaders("army", "general") + Leaders("navy", "admiral") +
                        "if = { limit = { " + vacancies + " } " + receipt("partial") + "} else = { " + receipt("leaders") +
                        "} } else = { " + receipt("full") + "}\n";
                    break;
                case "B8": body = Supply(goods, Scale(id, value), receipt); break;
                default:
                    Eu5OneShot shot;
                    body = Eu5OneShot.ById.TryGetValue(id, out shot) ? shot.Script(target, value, receipt, location)
                        : Eu5Stock.Action(id, Scale(id, value), receipt, session);
                    break;
            }
            return "if = { limit = { " + Country(tag) + " }\n" + body + "}\n";
        }
    }
}
