using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using HEXSHIFT.Engine.Eu5;

// Evaluate the generated trigger_when/on_start pairs against an in-memory clock.
// Commands are recorded as text. No game, UI, process or filesystem access.
internal static class Eu5ClockTest
{
    static void Check(bool ok, string note)
    {
        if (!ok) throw new Exception("EU5 clock: " + note);
    }

    sealed class Clock
    {
        readonly Eu5Widget widget = new Eu5Widget("KOR");
        readonly Dictionary<string, string> variables = new Dictionary<string, string>();
        readonly Dictionary<string, string> inputs = new Dictionary<string, string> {
            { "InDebugMode", "True" }, { "GetPlayer.IsValid", "True" }, { "GetPlayer.IsPlayer", "True" },
            { "GameIsMultiplayer", "False" }, { "GameHasMultiplePlayers", "False" },
            { "GameIsIronman", "False" }, { "CanGetAchievements", "False" },
            { "GetPlayer.GetTag", "KOR" }, { "GetPlayer.GetID", "42" }
        };
        string[][][] states;
        string command;

        string Evaluate(string[] tokens, ref int pos)
        {
            string name = tokens[pos++];
            if (name.StartsWith("'")) return name.Trim('\'');
            if (pos == tokens.Length || tokens[pos] != "(") return inputs[name];
            ++pos;
            string a = Evaluate(tokens, ref pos), b = null, old;
            if (tokens[pos] == ",") { ++pos; b = Evaluate(tokens, ref pos); }
            Check(tokens[pos++] == ")", "invalid call " + name);
            switch (name)
            {
                case "And": return (bool.Parse(a) && bool.Parse(b)).ToString();
                case "Or": return (bool.Parse(a) || bool.Parse(b)).ToString();
                case "Not": return (!bool.Parse(a)).ToString();
                case "EqualTo_string": return (a == b).ToString();
                case "ToString_int32": return a;
                case "GetVariableSystem.HasValue": return (variables.TryGetValue(a, out old) && old == b).ToString();
                case "GetVariableSystem.Set": variables[a] = b; break;
                case "GetVariableSystem.ClearIf":
                    if (variables.TryGetValue(a, out old) && old == b) variables.Remove(a);
                    break;
                case "ExecuteConsoleCommand":
                    Check(command == null, "two commands at hour " + inputs["GetDateStringWithHour"]);
                    command = a;
                    break;
                default: throw new Exception("Unknown EU5 clock expression " + name);
            }
            return null;
        }

        string Eval(string[] tokens)
        {
            int pos = 0;
            string result = Evaluate(tokens, ref pos);
            Check(pos == tokens.Length, "trailing expression tokens");
            return result;
        }

        string Frame(int hour, bool paused)
        {
            inputs["GetDateString"] = (hour / 24).ToString();
            inputs["GetDateStringWithHour"] = hour.ToString();
            inputs["IsGamePaused"] = paused.ToString();
            command = null;
            // Resolve simultaneous triggers before actions can mask a midnight collision.
            foreach (var state in states.Where(s => bool.Parse(Eval(s[0]))).ToArray())
                foreach (var action in state.Skip(1)) Eval(action);
            return command ?? "";
        }

        static void Effects(string effect, bool morale, decimal food, string note)
        {
            Check(Regex.Matches(effect, "add_morale = 100").Count == (morale ? 1 : 0), "morale " + note);
            foreach (string key in new[] { "add_food_percentage", "change_province_food_percentage" })
                Check(Regex.Matches(effect, key).Count == (food > 0 ? 1 : 0) &&
                    (food == 0 || effect.Contains(key + " = " + (food / 100m).ToString("0.##",
                        System.Globalization.CultureInfo.InvariantCulture) + " }")), key + " " + note);
        }

        internal void Install(string op, bool morale, decimal food, int hour = 0)
        {
            string ticket = Eu5Widget.Ticket();
            string text = widget.Request(ticket, op, morale, food, new string[0]);
            states = text.Split(new[] { "state = {" }, StringSplitOptions.None).Skip(1)
                .Select(s => Regex.Matches(s, @"(?:trigger_when|on_start) = ""\[(.*?)\]""").Cast<Match>()
                    .Select(m => Regex.Matches(m.Groups[1].Value, @"'[^']*'|[\w.]+|[(),]").Cast<Match>()
                        .Select(t => t.Value).ToArray()).ToArray()).ToArray();
            Check(Frame(hour, false) == "run " + Eu5LinkFiles.RunFile(ticket), op + " request");
            Effects(Eu5Effects.Script("KOR", ticket, op, op == "A10" ? 1 : food),
                op == "A10", op == "A11" ? food : 0, op);
            Expect(hour, false, false, 0);
        }

        internal void Expect(int hour, bool paused, bool morale, decimal food)
        {
            string effect = Frame(hour, paused), note = "at hour " + hour + " paused=" + paused;
            Check(morale || food > 0 ? effect.StartsWith("effect ") && effect.Contains(Eu5Effects.Country("KOR")) :
                effect.Length == 0, "unexpected dispatch " + note);
            Effects(effect, morale, food, note);
            Check(Frame(hour, paused).Length == 0, "duplicate dispatch " + note);
        }

        internal void NewPlayer()
        {
            inputs["GetPlayer.GetID"] = "43";
            Expect(24, false, false, 0);
            inputs["GetPlayer.GetID"] = "42";
            Expect(48, false, false, 0);
        }

        internal void Guards()
        {
            foreach (string key in inputs.Keys.ToArray())
            {
                if (key.StartsWith("GetDate") || key == "IsGamePaused" || key == "GetPlayer.GetTag" || key == "GetPlayer.GetID") continue;
                string old = inputs[key];
                inputs[key] = (!bool.Parse(old)).ToString();
                Expect(24, false, false, 0);
                inputs[key] = old;
            }
            variables["hs_eu5_session"] = Eu5Widget.Ticket();
            Expect(24, false, false, 0);
            variables["hs_eu5_session"] = widget.Session;
            Expect(24, false, true, 25);
            // Let the generated country watcher retire the session. Returning must not reactivate it.
            inputs["GetPlayer.GetTag"] = "FRA";
            Expect(48, false, false, 0);
            inputs["GetPlayer.GetTag"] = "KOR";
            Expect(72, false, false, 0);
        }
    }

    internal static void Run()
    {
        foreach (bool paused in new[] { false, true })
        foreach (bool morale in new[] { false, true })
        foreach (decimal food in new[] { 0m, 100m })
        {
            var c = new Clock();
            c.Install("hello", false, 0);
            if (morale) c.Install("A10", true, 0);
            if (food > 0) c.Install("A11", morale, food);
            if (!morale && food == 0) c.Install("stopped", false, 0);
            for (int h = 1; h <= 6 * 24; ++h)
                c.Expect(paused ? 0 : h, paused, !paused && morale, !paused && h % 24 == 0 ? food : 0);
            // A pause just as the date changes defers both grants until resume.
            int midnight = paused ? 24 : 7 * 24;
            c.Expect(midnight, true, false, 0);
            c.Expect(midnight, false, morale, food);
            c.Install("stopped", false, 0, midnight);
            c.Expect(midnight + 24, false, false, 0);
        }
        var edit = new Clock();
        edit.Install("hello", false, 0);
        edit.Install("A10", true, 0);
        edit.Install("A11", true, 100);
        edit.Install("configure", true, 25, 1);
        edit.Expect(2, false, true, 0);
        edit.Guards();
        var restart = new Clock();
        restart.Install("hello", false, 0);
        restart.Install("A10", true, 0);
        restart.NewPlayer();
        Console.WriteLine("EU5 widget clock: 8 scenarios, six days, pause/resume, edits and player guards passed");
    }
}
