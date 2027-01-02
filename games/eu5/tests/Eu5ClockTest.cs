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
        readonly Dictionary<string, string> scripts = new Dictionary<string, string>();
        readonly Dictionary<string, string> inputs = new Dictionary<string, string> {
            { "InDebugMode", "True" }, { "GetPlayer.IsValid", "True" }, { "GetPlayer.IsPlayer", "True" },
            { "GameIsMultiplayer", "False" }, { "GameHasMultiplePlayers", "False" },
            { "GameIsIronman", "False" }, { "CanGetAchievements", "False" },
            { "GetPlayer.GetTag", "KOR" }, { "GetPlayer.GetID", "42" }
        };
        string[][][] states;
        string[][][] clockStates;
        string command;
        string unavailable;

        void Dispatch(string action)
        {
            Check(command == null, "two commands at hour " + inputs["GetDateStringWithHour"]);
            command = action;
        }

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
                case "GetScriptedGui":
                    string method = tokens[pos++];
                    foreach (string part in new[] { "(", "GuiScope.SetRoot", "(", "GetPlayer.MakeScope", ")", ".End", ")" })
                        Check(tokens[pos++] == part, "scripted GUI player scope " + a);
                    Check(scripts.ContainsKey(a), "missing scripted GUI definition " + a);
                    if (method == ".IsValid") return (a != unavailable).ToString();
                    Check(method == ".Execute" && a != unavailable, "invalid scripted GUI execution " + a);
                    Dispatch(a);
                    break;
                case "ExecuteConsoleCommand":
                    Check(a.StartsWith("run "), "unexpected inline console effect");
                    Dispatch(a);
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

        static void Amount(string body, string key, decimal expected, string note)
        {
            var values = Regex.Matches(body, @"\b" + key + @"\s*=\s*([^\s}]+)");
            Check(values.Count == (expected == 0 ? 0 : 1) && (expected == 0 ||
                decimal.Parse(values[0].Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture) == expected),
                key + " " + note);
        }

        static void Effects(string body, bool morale, decimal food, string note)
        {
            Amount(body, "add_morale", morale ? 100 : 0, note);
            Amount(body, "add_food_percentage", food / 100m, note);
            Amount(body, "change_province_food_percentage", food / 100m, note);
        }

        // Split only top-level definitions, keeping each key paired with its actual nested effect.
        void LoadScripts(decimal food)
        {
            scripts.Clear();
            string source = Regex.Replace(Eu5Grants.Definitions(widget.Session, "KOR", food), @"#[^\r\n]*", "");
            var words = Regex.Matches(source, @"[{}=]|[^\s{}=]+").Cast<Match>().Select(m => m.Value).ToArray();
            for (int i = 0; i < words.Length; )
            {
                string key = words[i++];
                Check(words[i++] == "=" && words[i++] == "{", "invalid definition " + key);
                int first = i, depth = 1;
                while (i < words.Length && depth > 0)
                {
                    string word = words[i++];
                    if (word == "{") ++depth;
                    if (word == "}") --depth;
                }
                Check(depth == 0, "unterminated definition " + key);
                string body = string.Join(" ", words.Skip(first).Take(i - first - 1));
                Check(body.Contains("ai_is_valid = { always = no }") &&
                    body.Contains("effect = { root = { if = { limit = { " + Eu5Effects.Country("KOR") + " }"),
                    "player-only effect " + key);
                scripts.Add(key, body);
            }
            Check(scripts.Count == (food > 0 ? 3 : 1), "unexpected grant definition count");
            Grant(true, 0);
            if (food > 0) { Grant(false, food); Grant(true, food); }
        }

        string Grant(bool morale, decimal food)
        {
            string key = Eu5Grants.Key(widget.Session, morale, food);
            Check(scripts.ContainsKey(key), "missing grant " + key);
            Effects(scripts[key], morale, food, key);
            return key;
        }

        static string[][][] ParseStates(string text)
        {
            return Regex.Split(text, @"\bstate\s*=\s*\{").Skip(1)
                .Select(s => Regex.Matches(s, @"(?:trigger_when|on_start)\s*=\s*""\[(.*?)\]""").Cast<Match>()
                    .Select(m => Regex.Matches(m.Groups[1].Value, @"'[^']*'|[\w.]+|[(),]").Cast<Match>()
                        .Select(t => t.Value).ToArray()).ToArray()).ToArray();
        }

        internal void Install(string op, bool morale, decimal food, int hour = 0)
        {
            string ticket = Eu5Widget.Ticket();
            states = ParseStates(widget.Request(ticket, op, morale, food, new string[0]));
            if (morale || food > 0)
            {
                LoadScripts(food);
                Check(Frame(hour, false) == "", "activation before clock window was mounted");
                clockStates = ParseStates(widget.RepeatBody(morale, food, ticket));
                states = states.Concat(clockStates).ToArray();
                // Invalidate only the expected key so checking a different action cannot pass.
                unavailable = Grant(morale, food);
                Check(Frame(hour, false) == "", op + " request when scripted GUI is invalid");
                unavailable = null;
                Check(Frame(hour, true) == "", "clock window can initialize while paused");
                widget.ClockTicket = ticket;
            }
            Check(Frame(hour, false) == "run " + Eu5LinkFiles.RunFile(ticket), op + " request");
            Effects(Eu5Effects.Script("KOR", ticket, op, op == "A10" ? 1 : food),
                op == "A10", op == "A11" ? food : 0, op);
            Expect(hour, false, false, 0);
        }

        internal void LoseRequestWindow()
        {
            states = clockStates;
        }

        internal void Expect(int hour, bool paused, bool morale, decimal food)
        {
            string note = "at hour " + hour + " paused=" + paused;
            string expected = morale || food > 0 ? Grant(morale, food) : "";
            if (expected != "")
            {
                unavailable = expected;
                Check(Frame(hour, paused) == "", "invalid script consumed tick " + note);
                unavailable = null;
            }
            Check(Frame(hour, paused) == expected, "unexpected dispatch " + note);
            Check(Frame(hour, paused).Length == 0, "duplicate dispatch " + note);
        }

        internal void NewPlayer()
        {
            inputs["GetPlayer.GetID"] = "43";
            Expect(24, false, false, 0);
            inputs["GetPlayer.GetID"] = "42";
            Expect(48, false, false, 0);
        }

        internal void RetainedWindow()
        {
            Install("hello", false, 0);
            var oldHello = states;
            Install("A11", false, 25);
            var oldGrant = states;
            Install("stopped", false, 0);
            var last = states;
            // Simulate EU5 retaining two superseded GUI objects. Neither may
            // send its run command again or resurrect a retired timer.
            for (int i = 0; i < 8; ++i)
                foreach (var previous in new[] { oldHello, oldGrant, last })
                {
                    states = previous;
                    Expect(24 + i, false, false, 0);
                }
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
        new Clock().RetainedWindow();
        var detached = new Clock();
        detached.Install("hello", false, 0);
        detached.Install("A11", false, 50);
        detached.Install("A10", true, 50);
        detached.LoseRequestWindow();
        detached.Expect(24, false, true, 50);
        detached.Expect(25, false, true, 0);
        detached.Install("stopped", false, 50, 25);
        detached.LoseRequestWindow();
        detached.Expect(26, false, false, 0);
        detached.Expect(48, false, false, 50);
        detached.Install("stopped", false, 0, 48);
        detached.LoseRequestWindow();
        detached.Expect(72, false, false, 0);
        // EU5 supports daily and two-hour ticks. Also stress every individual hour.
        foreach (int step in new[] { 24, 2, 1 })
        foreach (bool paused in new[] { false, true })
        foreach (bool morale in new[] { false, true })
        foreach (decimal food in new[] { 0m, 100m })
        {
            var c = new Clock();
            c.Install("hello", false, 0);
            if (morale) c.Install("A10", true, 0);
            if (food > 0) c.Install("A11", morale, food);
            if (!morale && food == 0) c.Install("stopped", false, 0);
            for (int h = step; h <= 6 * 24; h += step)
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
        Console.WriteLine("EU5 widget clock: 24 scenarios, six days, script validity, pause/resume, edits and player guards passed");
    }
}
