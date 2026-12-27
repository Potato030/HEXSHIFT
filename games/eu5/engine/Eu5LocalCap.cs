using System;

namespace HEXSHIFT.Engine.Eu5
{
    // This stock event modifier has just one field: local_max_control = 0.1.
    // A country holds a reference to exactly one site. Keep it across UI
    // selection changes so that cleanup never depends on the current view.
    internal static class Eu5LocalCap
    {
        internal const string Tracking = "selected_control_cap";
        const string Key = "increased_kephale_support";
        const string Present = "has_location_modifier = " + Key;
        const string Unbound = "NOR = { has_variable = hexshift_cap_site has_variable = hexshift_cap_token }";
        const string Vacant = "NOR = { " + Present + " has_variable = hexshift_cap_owner " +
            "has_variable = hexshift_cap_session has_variable = hexshift_cap_size }";
        const string Strength = "location_modifier_strength = { modifier = " + Key + " value = var:hexshift_cap_size }";
        const string Begin = "save_scope_as = hs_cap_origin\n";

        internal static bool Selected(string id, int target) { return id == "control_cap" && target == 0; }

        internal static string Bound(string nonce)
        {
            return "has_variable = hexshift_cap_token var:hexshift_cap_token = " + nonce;
        }

        static string Mark(string nonce)
        {
            return "has_variable = hexshift_cap_session var:hexshift_cap_session = " + nonce +
                " has_variable = hexshift_cap_owner var:hexshift_cap_owner = scope:hs_cap_origin has_variable = hexshift_cap_size";
        }

        static string If(string test, string yes, string no)
        {
            return "if = { limit = { " + test + " }\n" + yes + "} else = {\n" + no + "}\n";
        }

        // Saves can carry a previous session's cap to another machine. Only a
        // manual ON for the very same player-controlled site may reclaim it.
        // Neither loading a save nor releasing an unrelated session does so.
        static string ResumeSelected(string name, string nonce)
        {
            string stored = "has_variable = hexshift_cap_site var:hexshift_cap_site = " + name +
                " has_variable = hexshift_cap_token var:hexshift_cap_token >= 1 var:hexshift_cap_token <= 268435456" +
                " NOT = { var:hexshift_cap_token = " + nonce + " }";
            string matches = name + " = { " + Mark("scope:hs_saved_token") +
                " var:hexshift_cap_size >= 0.1 var:hexshift_cap_size <= 20 " + Present + " " + Strength + " }";
            return "if = { limit = { " + stored + " }\n" +
                "save_scope_value_as = { name = hs_saved_token value = var:hexshift_cap_token }\n" +
                "if = { limit = { " + matches + " }\n" +
                "set_variable = { name = hexshift_cap_token value = " + nonce + " }\n" +
                name + " = { set_variable = { name = hexshift_cap_session value = " + nonce + " } }\n}\n}\n";
        }

        // Leave pre-existing or subsequently replaced event effects alone. The
        // saved scope remains usable even after the site changes hands.
        internal static string Cleanup(string nonce)
        {
            string remove = "change_location_modifier_size = { modifier = " + Key +
                " value = { value = 0 subtract = var:hexshift_cap_size } recalculate_immediately = yes }\n" +
                "if = { limit = { " + Present + " } remove_location_modifier = " + Key + " }\n";
            return Begin + "if = { limit = { " + Bound(nonce) + " has_variable = hexshift_cap_site }\n" +
                "save_scope_value_as = { name = hs_cap_cleared value = 0 }\n" +
                "var:hexshift_cap_site ?= {\nif = { limit = { " + Mark(nonce) + " }\n" +
                "if = { limit = { " + Present + " " + Strength + " }\n" + remove + "}\n" +
                "if = { limit = { NOT = { " + Present + " } }\nremove_variable = hexshift_cap_size\n" +
                "remove_variable = hexshift_cap_owner\nremove_variable = hexshift_cap_session\n" +
                "save_scope_value_as = { name = hs_cap_cleared value = 1 }\n}\n}\n}\n" +
                "if = { limit = { scope:hs_cap_cleared = 1 } remove_variable = hexshift_cap_site " +
                "remove_variable = hexshift_cap_token }\n}\n";
        }

        internal static string Action(Eu5Location site, decimal amount, string session, Func<string, string> reply,
            bool editingSite = false)
        {
            string nonce = Eu5Stock.SessionId(session);
            string cleanup = Cleanup(nonce);
            if (amount == 0)
                return cleanup + If(Unbound, reply("off"), reply("occupied"));
            if (site == null) throw new ArgumentException("게임에서 보정할 지점을 선택하세요.");
            string name = "location:" + site.Tag;
            string own = "exists = " + name + " " + name + " = { owner = root controller = root }";
            string size = Eu5Stock.Number(amount * 10m), half = Eu5Stock.Number(amount * 5m);
            string free = Unbound + " " + name + " = { " + Vacant + " }";
            string same = Bound(nonce) + " has_variable = hexshift_cap_site var:hexshift_cap_site = " + name +
                " " + name + " = { " + Mark(nonce) + " " + Present + " " + Strength + " }";
            // Split the strength so a nonzero change forces an immediate refresh
            // while paused. Never change local_control itself.
            string add = "set_variable = { name = hexshift_cap_site value = " + name + " }\n" +
                "set_variable = { name = hexshift_cap_token value = " + nonce + " }\n" +
                name + " = {\nsave_scope_value_as = { name = hs_cap_goal value = { value = modifier:local_max_control add = " +
                Eu5Stock.Number(amount) + " } }\nsave_scope_value_as = { name = hs_cap_current value = local_control }\n" +
                "set_variable = { name = hexshift_cap_owner value = root }\n" +
                "set_variable = { name = hexshift_cap_session value = " + nonce + " }\n" +
                "set_variable = { name = hexshift_cap_size value = " + size + " }\n" +
                "add_location_modifier = { modifier = " + Key + " size = " + half + " days = -1 mode = replace }\n" +
                "change_location_modifier_size = { modifier = " + Key + " value = " + half + " recalculate_immediately = yes }\n}\n";
            string verified = same + " " + name +
                " = { modifier:local_max_control = scope:hs_cap_goal local_control = scope:hs_cap_current }";
            // Only an explicit ON may create or reclaim a modifier. Value edits
            // require the original live binding even if the site is ours again.
            string resume = editingSite ? "" : ResumeSelected(name, nonce);
            string allowed = editingSite ? same : "OR = { AND = { " + free + " } AND = { " + same + " } }";
            return Begin + If(own, resume + If(allowed,
                cleanup + If(free, add + If(verified, reply("on"), cleanup + reply("unchecked")), reply("unchecked")),
                reply("occupied")), reply("foreign_location"));
        }
    }
}
