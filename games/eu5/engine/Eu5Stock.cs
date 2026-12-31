using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace HEXSHIFT.Engine.Eu5
{
    // Only use country modifiers that are already present in the stock build.
    // No live edits to EU5's static modifier or scripted GUI databases.
    internal static class Eu5Stock
    {
        internal sealed class Part
        {
            internal readonly string Key;
            internal readonly decimal Size;

            internal Part(string key, decimal size)
            {
                Key = key;
                Size = size;
            }

            internal string Owner { get { return "hexshift_v1_" + Key; } }
            internal string Session { get { return "hexshift_session_" + Key; } }
            internal string Present { get { return "has_country_modifier = " + Key; } }
            internal string Owns
            {
                get { return "has_variable = " + Owner + " " + Present +
                    " country_modifier_strength = { modifier = " + Key + " value = var:" + Owner + " }"; }
            }
        }

        static readonly Dictionary<string, string> Fields = new Dictionary<string, string>(StringComparer.Ordinal) {
            { "A12", "global_monthly_food_modifier" }, { "A13", "global_population_growth" },
            { "A14", "country_cabinet_efficiency" }, { "A15", "global_construction_speed" },
            { "A16", "monthly_gold_income" }, { "A17", "tax_income_efficiency" }, { "A18", "trade_income" },
            { "A19", "discipline" }, { "A20", "naval_damage_done" }
        };

        internal static bool IsModifier(string id)
        {
            return Fields.ContainsKey(id) || Eu5Bonus.ById.ContainsKey(id);
        }

        internal static Part[] Parts(string id, decimal amount)
        {
            Eu5Bonus bonus;
            if (Eu5Bonus.ById.TryGetValue(id, out bonus))
            {
                Part primary = bonus.Part(amount);
                // Both stock entries affect pop_join_rebel_threshold by -0.05.
                // Opposite strengths cancel that field, including at fixed-point precision.
                if (id == "control_cap") return new[] { primary, new Part("chi_touring_censors", -primary.Size) };
                return new[] { primary };
            }
            switch (id)
            {
                case "A12": return new[] { new Part("invested_in_farming_output", amount * 20) };
                case "A13": return new[] { new Part("ned_secured_baltic_grain", amount * 200) };
                case "A14": return new[] { new Part("geheimer_konferenz", amount * 10) };
                case "A15":
                    // The first entry also affects building efficiency.
                    return new[] { new Part("advanced_masonry_techniques_modifier", amount * 4),
                        new Part("construction_wages", -amount * 4) };
                case "A16": return new[] { new Part("receiving_wako_sponsorship", amount / 5) };
                case "A17": return new[] { new Part("flo_harsh_economic_policies", amount * 20) };
                case "A18": return new[] { new Part("profitable_exports_modifier", amount * 20) };
                case "A19": return new[] { new Part("legendary_generals_modifier", amount * 20) };
                case "A20": return Naval(amount);
                default: throw new ArgumentOutOfRangeException("id");
            }
        }

        static Part[] Naval(decimal amount)
        {
            // EU5 truncates each product to five decimals before adding it.
            // Solve in those units. The pairs (+5%, +5%) and (+10%, +33%)
            // must sum to (requested damage, zero sailors). The last entry
            // cancels the second one's monthly prestige at the same precision.
            long target = (long)(Math.Abs(amount) * 100000m);
            decimal sign = Math.Sign(amount) / 100000m;
            long first = Math.Max(0L, target * 100 / 23 - 6);
            for (long b = first; b <= first + 14; ++b)
            {
                long sailors = b * 33 / 100;
                if (sailors - b / 10 != target) continue;
                return new[] {
                    new Part("anti_genoese_pact_modifier", sailors * 20 * sign),
                    new Part("strongest_pirate_modifier", -b * sign),
                    new Part("receiving_guarantee", -2 * b * sign)
                };
            }
            throw new ArgumentOutOfRangeException("amount");
        }

        static string Remove(Part p, bool sessionBound)
        {
            // Zero the exact strength we own and force recalculation while
            // paused. Never delete an existing or externally replaced effect.
            return "if = { limit = { " + p.Owns + " }\n" +
                "change_country_modifier_size = { modifier = " + p.Key + " value = { value = 0 subtract = var:" +
                p.Owner + " } recalculate_immediately = yes }\n" +
                "if = { limit = { " + p.Present + " } remove_country_modifier = " + p.Key + " }\n}\n" +
                "if = { limit = { has_variable = " + p.Owner + " NOT = { " + p.Present + " } } remove_variable = " +
                p.Owner + (sessionBound ? " if = { limit = { has_variable = " + p.Session + " } remove_variable = " +
                    p.Session + " }" : "") + " }\n";
        }

        static string Add(Part p)
        {
            // A zero delta does not force a refresh on this build. Apply the
            // final nonzero portion with the game's explicit recalculation flag.
            decimal first = Math.Truncate(p.Size * 50000m) / 100000m;
            if (first == 0 || p.Size == first) throw new ArgumentOutOfRangeException("amount");
            return "add_country_modifier = { modifier = " + p.Key + " size = " + Number(first) +
                " days = -1 mode = replace }\nchange_country_modifier_size = { modifier = " + p.Key +
                " value = " + Number(p.Size - first) + " recalculate_immediately = yes }\n" +
                "set_variable = { name = " + p.Owner + " value = " + Number(p.Size) + " }\n";
        }

        internal static string Number(decimal value)
        {
            if (Math.Round(value, 5) != value) throw new ArgumentOutOfRangeException("value");
            return value.ToString("0.#####", CultureInfo.InvariantCulture);
        }

        static string If(string test, string then, string otherwise)
        {
            return "if = { limit = { " + test + " }\n" + then + "} else = {\n" + otherwise + "}\n";
        }

        internal static string SessionId(string session)
        {
            Eu5Widget.CheckTicket(session);
            return (1 + Convert.ToInt32(session.Substring(0, 7), 16)).ToString(CultureInfo.InvariantCulture);
        }

        static string SessionMark(Part part, string nonce)
        {
            return "has_variable = " + part.Session + " var:" + part.Session + " = " + nonce;
        }

        // If the player changes tags, only undo the exact effects owned by this
        // connection. The game checks both the session stamp and current strength.
        internal static string Retire(string tag, string session)
        {
            Eu5Effects.Country(tag);
            string nonce = SessionId(session);
            var cleanup = new StringBuilder(Eu5LocalCap.Cleanup(nonce));
            var outstanding = new List<string> { "AND = { " + Eu5LocalCap.Bound(nonce) + " }" };
            foreach (var p in Eu5Bonus.ById.Keys.SelectMany(id => Parts(id, 0)))
            {
                string mark = SessionMark(p, nonce);
                cleanup.Append(If(mark + " " + p.Owns, Remove(p, true), ""));
                outstanding.Add("AND = { " + mark + " }");
            }
            string receipt = "error_log = HX5_" + session + "_";
            return "if = { limit = { " + Eu5Effects.Guard + " NOT = { tag = " + tag + " } exists = c:" + tag +
                " c:" + tag + " = { is_ai = yes is_human = no } }\nc:" + tag + " = {\n" + cleanup +
                If("NOR = { " + String.Join(" ", outstanding) + " }", receipt + "retired\n", receipt + "retained\n") +
                "}\n}\n" +
                "if = { limit = { " + Eu5Effects.Country(tag) + " " + Eu5LocalCap.Bound(nonce) +
                " has_variable = hexshift_cap_site var:hexshift_cap_site = { NOT = { AND = { owner = root controller = root } } } }\n" +
                Eu5LocalCap.Cleanup(nonce) + If(Eu5LocalCap.Bound(nonce), receipt + "site_retained\n", receipt + "site_lost\n") + "}\n";
        }

        internal static string Action(string id, decimal amount, Func<string, string> reply, string session = null)
        {
            var pieces = Parts(id, amount);
            string safe = String.Join(" ", pieces.Select(p => "OR = { NOT = { " + p.Present + " } AND = { " + p.Owns + " } }"));
            bool sessionBound = Eu5Bonus.ById.ContainsKey(id);
            string remove = String.Concat(pieces.Select(p => Remove(p, sessionBound)));
            string empty = "NOR = { " + String.Join(" ", pieces.Select(p => p.Present)) + " }";
            string action = reply("off");
            if (amount != 0)
            {
                Eu5Bonus bonus;
                var watch = new List<string> { Eu5Bonus.ById.TryGetValue(id, out bonus) ? bonus.Field : Fields[id] };
                if (id == "control_cap") watch.Add("pop_join_rebel_threshold");
                if (id == "A15") watch.Add("global_build_buildings_efficiency");
                if (id == "A20") { watch.Add("global_sailors_modifier"); watch.Add("monthly_prestige"); }
                var snapshot = new StringBuilder();
                string check = String.Join(" ", pieces.Select(p => p.Owns));
                for (int i = 0; i < watch.Count; ++i)
                {
                    string slot = "hs_expected_" + i.ToString(CultureInfo.InvariantCulture);
                    snapshot.Append("save_scope_value_as = { name = ").Append(slot).Append(" value = { value = modifier:")
                        .Append(watch[i]).Append(" add = ").Append(Number(i == 0 ? amount : 0)).Append(" } }\n");
                    check += " modifier:" + watch[i] + " = scope:" + slot;
                }
                string bind = "";
                if (bonus != null && session != null)
                {
                    string nonce = SessionId(session);
                    foreach (var part in pieces)
                    {
                        bind += "set_variable = { name = " + part.Session + " value = " + nonce + " }\n";
                        check += " " + SessionMark(part, nonce);
                    }
                }
                action = snapshot.ToString() + String.Concat(pieces.Select(Add)) + bind +
                    If(check, reply("on"), remove + reply("unchecked"));
            }
            return If(safe, remove + If(empty, action, reply("unchecked")), reply("occupied"));
        }

        internal static string Release(Func<string, string> reply, IEnumerable<string> touched, string session = null)
        {
            string nonce = session == null ? null : SessionId(session);
            var cleanup = new StringBuilder();
            var remaining = new List<string>();
            foreach (string id in touched.Distinct())
            {
                if (id == Eu5LocalCap.Tracking)
                {
                    if (nonce == null) throw new ArgumentException("세션을 확인하세요.");
                    cleanup.Append(Eu5LocalCap.Cleanup(nonce));
                    remaining.Add("AND = { " + Eu5LocalCap.Bound(nonce) + " }");
                    continue;
                }
                foreach (var p in Parts(id, 0))
                {
                    // An event may have changed one component. Keep the game's
                    // replacement, but don't report a successful cleanup of our pair.
                    bool bound = nonce != null && Eu5Bonus.ById.ContainsKey(id);
                    string mark = bound ? SessionMark(p, nonce) : p.Owns;
                    cleanup.Append(bound ? If(mark, Remove(p, true), "") : Remove(p, false));
                    remaining.Add("AND = { " + mark + " }");
                }
            }
            if (remaining.Count == 0) return reply("released");
            return cleanup + If("OR = { " + String.Join(" ", remaining) + " }", reply("unchecked"), reply("released"));
        }
    }
}
