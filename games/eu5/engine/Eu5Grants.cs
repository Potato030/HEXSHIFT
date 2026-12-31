using System;
using System.Globalization;

namespace HEXSHIFT.Engine.Eu5
{
    // EU5 compiles these actions when the file changes. Regular ticks invoke
    // a named action; they never send the console an effect to parse.
    internal static class Eu5Grants
    {
        internal const string FileName = "hexshift_link_grants.txt";
        const string Scope = "(GuiScope.SetRoot(GetPlayer.MakeScope).End)";

        internal static string Key(string session, bool morale, decimal food)
        {
            Eu5Widget.CheckTicket(session);
            string key = "hs5_" + session + "_";
            if (morale && food == 0) return key + "morale";
            if (food <= 0) throw new ArgumentOutOfRangeException("food");
            int units = (int)(Eu5Effects.Scale("A11", food) * 100000m);
            return key + (morale ? "both_" : "food_") + units.ToString(CultureInfo.InvariantCulture);
        }

        internal static string Invoke(string session, bool morale, decimal food)
        {
            return "GetScriptedGui('" + Key(session, morale, food) + "').Execute" + Scope;
        }

        internal static string Ready(string session, bool morale, decimal food)
        {
            return "GetScriptedGui('" + Key(session, morale, food) + "').IsValid" + Scope;
        }

        static string Entry(string session, string tag, bool morale, decimal food)
        {
            string effect = morale ? Eu5Effects.Repeat("A10", 1) : "";
            if (food > 0) effect += " " + Eu5Effects.Repeat("A11", food);
            return Key(session, morale, food) + " = {\n ai_is_valid = { always = no }\n" +
                " effect = { root = { if = { limit = { " + Eu5Effects.Country(tag) + " } " + effect + " } } }\n}\n";
        }

        internal static string Definitions(string session, string tag, decimal food)
        {
            string body = Entry(session, tag, true, 0);
            return food == 0 ? body : body + FoodEntries(session, tag, food);
        }

        internal static string FoodEntries(string session, string tag, decimal food)
        {
            if (food <= 0) throw new ArgumentOutOfRangeException("food");
            return Entry(session, tag, false, food) + Entry(session, tag, true, food);
        }
    }
}
