using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using HEXSHIFT.Engine.Eu5;

internal static class Eu5LinkTest
{
    static int checks;
    const string Tag = "KOR";
    static readonly string[] Goods = { "iron", "wood" };

    static void Check(bool ok, string note)
    {
        if (!ok) throw new Exception(note);
        ++checks;
    }

    static void Reject(Action work, string note)
    {
        try { work(); }
        catch (Exception e)
        {
            if (!(e is InvalidDataException || e is ArgumentException || e is InvalidOperationException || e is IOException)) throw;
            ++checks;
            return;
        }
        throw new Exception("Expected rejection: " + note);
    }

    static void Structure(string text)
    {
        int depth = 0;
        foreach (char c in text)
        {
            if (c == '{') depth++;
            if (c == '}' && --depth < 0) throw new Exception("unmatched closing brace");
        }
        Check(depth == 0 && !text.Contains("yh_"), "self-contained script");
    }

    static decimal T(decimal value) { return Math.Truncate(value * 100000m) / 100000m; }

    static void Modifiers()
    {
        Check(Eu5Effects.Scale("A16", 15) == 15, "flat monthly gold");
        Check(Eu5Effects.Scale("A13", .5m) == .005m, "population growth");
        Check(Eu5Effects.Scale("A11", 25) == .25m, "food ratio");
        Check(Eu5Link.ActionFor("A11", 25, 0) == "A11", "first food activation supplies immediately");
        Check(Eu5Link.ActionFor("A11", 30, 25) == "configure", "food edit uses the existing daily tick");
        Check(Eu5Link.ActionFor("A11", 0, 25) == "stopped", "zero stops food without another grant");
        Check(Eu5Link.ActionFor("A10", 1, 25) == "A10", "morale remains independent of a food edit");
        Check(Eu5Effects.Scale("B8", 125) == 125, "goods units");
        Reject(() => Eu5Effects.Scale("A13", 11), "growth range");
        Reject(() => Eu5Effects.Scale("A11", 101), "food range");
        Reject(() => Eu5Effects.Scale("A20", -91), "damage range");
        Reject(() => Eu5Effects.Scale("A17", .0001m), "fixed point");
        Reject(() => Eu5Effects.Scale("B8", 10001), "goods limit");
        Reject(() => Eu5Effects.Scale("A1", 1), "no direct fields");
        var ids = Eu5Effects.Ids.Where(Eu5Effects.IsStat).ToArray();
        var parts = ids.SelectMany(id => Eu5Stock.Parts(id, 1)).ToArray();
        Check(ids.Length == 24 && parts.Length == 28 && parts.Select(p => p.Key).Distinct().Count() == parts.Length, "no duplicate stock modifiers");
        Func<string, string> log = code => "log = " + code + "\n";
        string release = Eu5Stock.Release(log, ids);
        string goldOnly = Eu5Stock.Release(log, new[] { "A16" });
        Check(goldOnly.Contains("receiving_wako_sponsorship") && !goldOnly.Contains("invested_in_farming_output"), "session-scoped cleanup");
        Check(!Eu5Stock.Release(log, new string[0]).Contains("remove_"), "no cleanup on read-only connection");
        Structure(release);
        foreach (string id in ids)
        {
            decimal value = id == "A13" ? .005m : id == "A19" ? -.1m : 1m;
            string apply = Eu5Stock.Action(id, value, log);
            string off = Eu5Stock.Action(id, 0, log);
            Structure(apply);
            Structure(off);
            Check(apply.Contains("occupied") && apply.Contains("unchecked") && apply.Contains("modifier:") &&
                apply.Contains(" = scope:hs_expected_0") && apply.Contains("recalculate_immediately = yes"), "verify delta " + id);
            Check(!off.Contains("add_country_modifier") && off.Contains("log = off"), "disable " + id);
            if (id.StartsWith("A"))
                Check(!off.Contains("hexshift_session_") && !apply.Contains("hexshift_session_") &&
                    !Eu5Stock.Release(log, new[] { id }, Eu5Widget.Ticket()).Contains("hexshift_session_"),
                    "no nonexistent session keys for legacy modifiers " + id);
            foreach (var p in Eu5Stock.Parts(id, value))
            {
                Check(apply.Contains("set_variable = { name = " + p.Owner + " value = " + Eu5Stock.Number(p.Size)), "record exact strength");
                Check(off.Contains(p.Owns) && release.Contains(p.Owns) && release.Contains("remove_country_modifier = " + p.Key), "owner-only cleanup");
            }
        }
        var build = Eu5Stock.Parts("A15", .3m);
        Check(build[0].Size * .25m == .3m && build[0].Size + build[1].Size == 0, "building efficiency preserved");
        for (int i = 0; i <= 200; ++i)
        {
            decimal amount = Eu5Effects.Scale("control_cap", i);
            var cap = Eu5Stock.Parts("control_cap", amount);
            Check(cap.Length == 2 && cap[0].Key == "yua_purge_of_han_bureaucrats" &&
                cap[1].Key == "chi_touring_censors", "control modifier pair");
            Check(amount == i / 100m && T(-.1m * cap[0].Size) == amount, "control cap percentage points " + i);
            Check(T(-.05m * cap[0].Size) + T(-.05m * cap[1].Size) == 0, "rebel threshold unchanged " + i);
        }
        for (int i = -90; i <= 1000; ++i)
        {
            decimal amount = Eu5Effects.Scale("A20", i);
            var n = Eu5Stock.Parts("A20", amount);
            decimal a = n[0].Size, b = n[1].Size, c = n[2].Size;
            Check(T(.05m * a) + T(.1m * b) == amount, "damage precision " + i);
            Check(T(.05m * a) + T(.33m * b) == 0, "sailors unchanged " + i);
            Check(T(.2m * b) + T(-.1m * c) == 0, "prestige unchanged " + i);
        }
    }

    static void PlayerActions(string resourceRoot)
    {
        var catalog = new System.Web.Script.Serialization.JavaScriptSerializer()
            .Deserialize<System.Collections.Generic.Dictionary<string, object>[]>(
                File.ReadAllText(Path.Combine(resourceRoot, "features.json")))
            .Where(row => (string)row["game"] == "eu5").ToDictionary(row => (string)row["id"]);
        Check(Eu5Bonus.ById.Count == 15 && Eu5OneShot.ById.Count == 15, "30 player actions");
        var cap = catalog["control_cap"];
        Check(Convert.ToDecimal(cap["value"]) == 125m && Convert.ToDecimal(cap["min"]) == 0m &&
            Convert.ToDecimal(cap["max"]) == 200m && Convert.ToDecimal(cap["step"]) == 1m &&
            (string)cap["unitLabel"] == "%p" && (string)cap["status"] == "player-only", "control cap defaults");
        string ticket = Eu5Widget.Ticket();
        var widget = new Eu5Widget(Tag);
        string retirement = Eu5Stock.Retire(Tag, widget.Session);
        Structure(retirement);
        Check(retirement.Contains(Eu5Effects.Guard) && retirement.Contains("NOT = { tag = KOR }") &&
            retirement.Contains("c:KOR = { is_ai = yes is_human = no }") &&
            !retirement.Contains("add_country_modifier") && !retirement.Contains("every_country"), "cleanup-only former player");
        Reject(() => Eu5Stock.Retire("KOR }", widget.Session), "invalid old tag");
        Reject(() => Eu5Stock.Retire(Tag, "invalid"), "invalid session");
        var armed = widget.Request(ticket, "research_rate", false, 0, Goods, null, true);
        Check(widget.Idle().Contains("run " + Eu5LinkFiles.RunFile(widget.Session)) &&
            !widget.Idle().Contains("hs_request_") && !widget.Idle().Contains("hs_eu5_lease"), "keep only cleanup between commands");
        Check(armed.Contains("Not(EqualTo_string(GetPlayer.GetTag,'KOR'))") &&
            armed.Contains("run " + Eu5LinkFiles.RunFile(widget.Session)) &&
            !widget.Request(ticket, "hello", false, 0, Goods).Contains("hs_retire_"), "watch linked session only");
        foreach (var bonus in Eu5Bonus.ById.Values)
        {
            var row = catalog[bonus.Id];
            Check((string)row["kind"] == "modifier" && Convert.ToDecimal(row["step"]) == bonus.Step &&
                Convert.ToDecimal(row["max"]) == bonus.Maximum && row.ContainsKey("targets") == (bonus.Id == "control_cap"), bonus.Id);
            Reject(() => bonus.Scale(-bonus.Step), "negative");
            Reject(() => bonus.Scale(bonus.Maximum + bonus.Step), "oversize");
            Reject(() => bonus.Scale(bonus.Step / 2), "partial step");
            for (decimal value = bonus.Step; value <= bonus.Maximum; value += bonus.Step)
            {
                decimal amount = bonus.Scale(value);
                Check(bonus.Part(amount).Size * bonus.Coefficient == amount &&
                    amount * bonus.Unit == value, "exact fixed-point value " + bonus.Id);
            }
            int countryTarget = bonus.Id == "control_cap" ? 1 : 0;
            string on = Eu5Effects.Script(Tag, ticket, bonus.Id, bonus.Step, null, null, countryTarget, widget.Session);
            foreach (var part in Eu5Stock.Parts(bonus.Id, 0))
            {
                Check(on.Contains("set_variable = { name = " + part.Session) && on.Contains("var:" + part.Session + " = ") &&
                    retirement.Contains("var:" + part.Session + " = ") && retirement.Contains(part.Owns) &&
                    retirement.Contains("remove_variable = " + part.Session), "match session and strength " + part.Key);
            }
            Check(on.Contains("modifier:" + bonus.Field) && on.Contains("hexshift_v1_" + bonus.Key) &&
                on.Contains("_occupied") && on.Contains("_unchecked") && on.Contains("_on"), "verified owner");
        }
        foreach (var action in Eu5OneShot.ById.Values)
        {
            var row = catalog[action.Id];
            Check((string)row["kind"] == "number" && Convert.ToDecimal(row["step"]) == action.Step &&
                Convert.ToDecimal(row["min"]) == action.Step && Convert.ToDecimal(row["max"]) == action.Maximum, action.Id);
            int count = row.ContainsKey("targets") ? ((System.Collections.ICollection)row["targets"]).Count : 0;
            Check(count == action.TargetCount, "target list matches engine");
            Reject(() => action.Scale(0), "zero one-shot");
            Reject(() => action.Scale(action.Maximum + action.Step), "above limit");
            Reject(() => action.Scale(action.Step / 2), "fractional input");
            Reject(() => action.Script(-1, action.Step, x => x), "negative target");
            Reject(() => action.Script(Math.Max(1, count), action.Step, x => x), "target past end");
            for (int i = 0; i < Math.Max(count, 1); ++i)
            {
                var location = action.Id == "raise_control" && i == 2 ? SelectedLocation() : null;
                string effect = Eu5Effects.Script(Tag, ticket, action.Id, action.Maximum, null, null, i, widget.Session, location);
                Structure(effect);
                Check(effect.Contains(Eu5Effects.Guard + " tag = KOR") && effect.Contains("_applied")
                    && !effect.Contains("set_variable = ") && !effect.Contains("every_country = "), "one-shot ownership");
                if (action.Id.StartsWith("ruler_"))
                    Check(effect.Contains("any_country") && effect.Contains("ruler = root.") &&
                        effect.Contains("heir = root.") && effect.Contains(i == 0 ? "ruler.owner = root" : "heir.owner = root"),
                        "exclude shared people");
                if (action.Id == "institution_progress")
                    Check(effect.Split(new[] { "has_spawned = yes" }, StringSplitOptions.None).Length == (i == 0 ? 19 : 2),
                        "spawned institutions only");
                if ((action.Id == "raise_control" && i == 0) || action.Id == "integration_progress")
                    Check(effect.Contains("owner = root controller = root") && effect.Contains("max = 1 check_range_bounds"),
                        "one owned and controlled location");
                if (action.Id == "army_experience" || action.Id == "reinforce_army")
                    Check(effect.Contains("in_combat = no") && effect.Contains("is_regiment = yes owner = root controller = root") &&
                        effect.Contains("is_condottieri = no") && effect.Contains("is_mercenary = no") &&
                        effect.Contains("is_estate_private_regiment = no") && effect.Contains("is_levy = no"), "player regulars");
            }
            Eu5Link.CheckReply(action.Id, action.Step, "applied");
            Reject(() => Eu5Link.CheckReply(action.Id, action.Step, "unchanged"), "no false success");
        }
        string boost = Eu5Effects.Script(Tag, ticket, "control_cap", 125, null, null, 1, widget.Session);
        Check(boost.Contains("modifier:global_max_control add = 1.25") &&
            boost.Contains("modifier:pop_join_rebel_threshold add = 0") &&
            boost.Contains("modifier:pop_join_rebel_threshold = scope:hs_expected_1") &&
            !boost.Contains("change_control = ") && !boost.Contains("add_location_modifier") &&
            !boost.Contains("increased_kephale_support"), "country cap preserves actual control and rebel threshold");
        string[] touched = { "control_cap" };
        string release = Eu5Stock.Release(code => "log = " + code + "\n", touched, widget.Session);
        string disconnect = Eu5Effects.Script(Tag, ticket, "release", 0, null, touched, 0, widget.Session);
        Structure(release);
        Structure(disconnect);
        foreach (var part in Eu5Stock.Parts("control_cap", 0))
        {
            string mark = "var:" + part.Session + " = ";
            Check(release.Contains(mark) && disconnect.Contains(mark) && release.Contains(part.Owns) &&
                disconnect.Contains("remove_country_modifier = " + part.Key), "release only this connection's " + part.Key);
        }
        Reject(() => Eu5Stock.Release(code => code, touched, "invalid"), "invalid disconnect session");
        string single = Eu5Effects.Script(Tag, ticket, "raise_control", 5);
        Check(single.Contains("ordered_owned_location = ") && !single.Contains("every_owned_location = ") &&
            single.Contains("value = max_control subtract = local_control max = 0.05"), "cap single control recovery");
        string conquered = Eu5Effects.Script(Tag, ticket, "raise_control", 5, null, null, 1);
        Check(conquered.Contains("name = hs_control_done value = 0") &&
            conquered.Contains("name = hs_control_incomplete value = 0") &&
            conquered.Contains("scope:hs_control_done = 1") && conquered.Contains("scope:hs_control_incomplete = 1"),
            "don't reuse a previous recovery receipt when no locations qualify");
        Check(conquered.Contains("every_owned_location = { limit = { owner = root controller = root " +
                "integration_level = conquered local_control < max_control }") && !conquered.Contains("ordered_owned_location = ") &&
            conquered.Contains("value = local_control add = 0.05 max = max_control") &&
            conquered.Contains("local_control = scope:hs_control_expected") && conquered.Contains("_partial_control") &&
            conquered.Contains("max_control <= 0") && conquered.Contains("_no_control_cap") &&
            !conquered.Contains("add_country_modifier") && !conquered.Contains("set_integration_level"),
            "recover controlled conquests within their local caps");
        Check(Eu5Effects.Script(Tag, ticket, "rebel_relief", 5).Contains(
            "value = rebel_progress max = 0.05 multiply = -1"), "never exceed remaining unrest");
        Check(Eu5Effects.Script(Tag, ticket, "pop_satisfaction", 5).Contains(
            "value = scope:hs_pop_goal subtract = pop_satisfaction"), "refresh before applying pop difference");
    }

    static async Task Handshakes()
    {
        string ticket = Eu5Widget.Ticket();
        Check(Eu5Effects.Script(Tag, ticket, "hello", 0) ==
            "if = { limit = { " + Eu5Effects.Country(Tag) + " }\nerror_log = HX5_" + ticket + "_ready\n}\n",
            "retryable hello only logs a readiness receipt for the player");

        for (int failures = 0; failures <= 2; ++failures)
        {
            int calls = 0;
            TimeoutException last = null, received = null;
            try
            {
                await Eu5Link.Handshake(() => {
                    if (++calls > failures) return Task.FromResult(true);
                    var failed = new TaskCompletionSource<bool>();
                    last = new TimeoutException();
                    failed.SetException(last);
                    return failed.Task;
                }, CancellationToken.None);
            }
            catch (TimeoutException e) { received = e; }
            Check(calls == Math.Min(2, failures + 1) && received == (failures == 2 ? last : null),
                "retry hello once only, propagating a second timeout");
        }
        foreach (var error in new Exception[] { new InvalidDataException(), new InvalidOperationException(),
            new ArgumentException(), new OperationCanceledException() })
        {
            int calls = 0;
            var failed = new TaskCompletionSource<bool>();
            failed.SetException(error);
            Exception received = null;
            try { await Eu5Link.Handshake(() => { ++calls; return failed.Task; }, CancellationToken.None); }
            catch (Exception e) { received = e; }
            Check(calls == 1 && (error is OperationCanceledException ? received is OperationCanceledException : received == error),
                "do not retry or mask " + error.GetType().Name);
        }
        foreach (bool before in new[] { true, false })
        using (var stop = new CancellationTokenSource())
        {
            int calls = 0;
            if (before) stop.Cancel();
            try
            {
                await Eu5Link.Handshake(() => {
                    ++calls;
                    stop.Cancel();
                    throw new TimeoutException();
                }, stop.Token);
                throw new Exception("Expected cancelled hello");
            }
            catch (OperationCanceledException) { Check(calls == (before ? 0 : 1), "cancel before initial hello or retry"); }
        }
    }

    static void Commands()
    {
        var widget = new Eu5Widget(Tag);
        string ticket = Eu5Widget.Ticket();
        Check(Eu5Effects.Ids.Distinct().Count() == 44, "44 additional actions");
        string firstHello = widget.Request(ticket, "hello", false, 0, Goods);
        var second = new Eu5Widget(Tag);
        string secondHello = second.Request(Eu5Widget.Ticket(), "hello", false, 0, Goods);
        Check(firstHello.Contains("Set('hs_eu5_sent_" + widget.Session + "'") &&
            !secondHello.Contains("hs_eu5_sent_" + widget.Session) &&
            !firstHello.Contains("hs_eu5_sent_" + second.Session) &&
            !firstHello.Contains("'hs_eu5_sent'"), "a second session cannot re-arm the first window");
        string boot = widget.StartWindow(ticket);
        Check(boot.Contains("gui.createwidget gui/" + Eu5LinkFiles.Name + ".gui " + Eu5LinkFiles.Name) &&
            boot.Contains("hs_eu5_issued_" + ticket) && boot.Contains("hs_eu5_created_" + ticket) &&
            boot.Contains("InDebugMode") && boot.Contains("GetPlayer.IsPlayer") && boot.Contains("GetPlayer.GetTag,'KOR'") &&
            boot.Contains("Not(GameIsMultiplayer)") && boot.Contains("Not(GameHasMultiplePlayers)") &&
            boot.Contains("Not(GameIsIronman)") && boot.Contains("Not(CanGetAchievements)") &&
            !boot.Contains("run ") && !boot.Contains("effect ") && Regex.Matches(boot, "ExecuteConsoleCommand").Count == 1,
            "late registration creates only an inert single-player window");
        Reject(() => widget.StartWindow("bad"), "invalid bootstrap marker");
        Structure(boot);
        foreach (string id in Eu5Effects.Ids)
        {
            string key = id == "B8" ? "iron" : null;
            string effect = Eu5Effects.Script(Tag, ticket, id, 1m, key, null, id == "control_cap" ? 1 : 0, widget.Session);
            string request = widget.Request(ticket, id, true, 50, Goods, key);
            Structure(effect);
            Structure(request);
            Check(effect.StartsWith("if = { limit = { " + Eu5Effects.Guard + " tag = KOR }") &&
                effect.Contains("HX5_" + ticket + "_"), "scoped receipt " + id);
            Check(request.Contains("InDebugMode") && request.Contains("Not(GameIsMultiplayer)") &&
                request.Contains("Not(GameHasMultiplePlayers)") && request.Contains("Not(GameIsIronman)") &&
                request.Contains("Not(CanGetAchievements)") && request.Contains("GetPlayer.GetID") &&
                request.Contains("GetPlayer.GetTag,'KOR'"), "session checks " + id);
            Check(request.Contains("run " + Eu5LinkFiles.RunFile(ticket)) &&
                request.Contains("Not(GetVariableSystem.HasValue('hs_eu5_sent_" + widget.Session + "'"), "one dispatch " + id);
            Check(request.Contains(Eu5Widget.RepeatEnd(widget.Session)) && !request.Contains("hs_eu5_lease") &&
                !request.Contains(".Execute(") && request.Contains("GetDateStringWithHour"), "no clock inside a transient window");
            Check(request.Contains("_pause") == (id != "A10" && id != "A11"), "pause guard " + id);
            if (id == "B6") Check(effect.Contains("has_commander = no") && effect.Contains("every_navy") &&
                effect.Contains("every_army") && effect.Contains("_partial"), "only vacant slots");
            if (id == "court_999") Check(effect.Contains("adm = 99 dip = 99 mil = 99"), "court target");
            if (id == "B8") Check(effect.Contains("has_merchant = prev") && effect.Contains("location.owner = root") &&
                effect.Contains("any_market_present_in_country") && effect.Contains("_shared") &&
                request.Contains("GetGoods.GetKey,'iron'"), "market and goods checks");
        }
        string pick = widget.Request(ticket, "pick", false, 0, Goods);
        Check(pick.Contains("_pick_iron") && pick.Contains("_pick_wood") && !pick.Contains("run ") &&
            !pick.Contains("add_goods_supply"), "selection is read-only");
        string stop = widget.Request(ticket, "stopped", false, 0, Goods);
        Check(!stop.Contains("hs_eu5_lease") && !stop.Contains("GetScriptedGui(") &&
            !stop.Contains("add_morale") && !stop.Contains("add_food_percentage"), "no stale repetitions");
        Reject(() => new Eu5Widget("KOR'"), "country");
        Reject(() => new Eu5Widget("KOR\n"), "country trailing line");
        Reject(() => widget.Request(ticket, "B8", false, 0, Goods, "gold"), "unknown goods");
        Reject(() => Eu5Effects.Script(Tag, ticket, "B8", 1, "iron }"), "goods syntax");
        Reject(() => Eu5Effects.Script(Tag, ticket, "B8", 0, "iron"), "empty supply");
        Reject(() => widget.Request(ticket, "run", false, 0, Goods), "arbitrary text");
        Reject(() => Eu5LinkFiles.RunFile("../other"), "command path");
    }

    static string Widget(string request, string name)
    {
        return request.Split(new[] { "\n widget = {" }, StringSplitOptions.None)
            .Single(section => section.Contains("name = \"hs_" + name + "\""));
    }

    static void GrantDefinitions()
    {
        string session = Eu5Widget.Ticket();
        string morale = Eu5Grants.Key(session, true, 0), food = Eu5Grants.Key(session, false, 5);
        string both = Eu5Grants.Key(session, true, 5);
        string[] keys = { morale, food, both, Eu5Grants.Key(session, true, 5.001m),
            Eu5Grants.Key(Eu5Widget.Ticket(), true, 5) };
        Check(keys.Distinct().Count() == keys.Length && keys.All(k => Regex.IsMatch(k, @"\A[a-z][a-z0-9_]*\z")),
            "session, grant type and percentage identify distinct script-safe actions");
        Check(both == Eu5Grants.Key(session, true, 5.000m) && both.Contains(session) &&
            both.EndsWith("_5000", StringComparison.Ordinal), "canonical scaled food amount in name");
        Reject(() => Eu5Grants.Key(session + "'", true, 0), "unsafe session name");
        Reject(() => Eu5Grants.Key(session, false, 0), "no empty recurring action");
        Reject(() => Eu5Grants.Key(session, true, -1), "negative food");
        Reject(() => Eu5Grants.Key(session, false, 100.001m), "food limit");
        Reject(() => Eu5Grants.Key(session, false, 5.0001m), "no key collision from rounding");
        Reject(() => Eu5Grants.Definitions(session, "KOR }", 5), "unsafe scripted country");

        string plain = Eu5Grants.Definitions(session, Tag, 0);
        string all = Eu5Grants.Definitions(session, Tag, 5);
        Structure(plain);
        Structure(all);
        var entries = Regex.Matches(all, @"(?ms)^([a-z0-9_]+) = \{.*?^\}").Cast<Match>()
            .ToDictionary(m => m.Groups[1].Value, m => m.Value);
        Check(entries.Count == 3 && entries[morale] == plain.TrimEnd() && entries.ContainsKey(food) &&
            entries.ContainsKey(both), "morale only until food is configured");
        Check(!all.Contains("error_log") && !all.Contains("ExecuteConsoleCommand") && !all.Contains("every_country"),
            "scripted grants require no console calls, probes or country iteration");
        foreach (var pair in entries)
        {
            string body = pair.Value;
            Check(body.Contains("ai_is_valid = { always = no }") &&
                body.Contains("root = { if = { limit = { " + Eu5Effects.Country(Tag) + " }"),
                "single human country enforced inside every grant");
            Check(Regex.Matches(body, "add_morale = 100").Count == (pair.Key == food ? 0 : 1) &&
                Regex.Matches(body, @"change_province_food_percentage = 0\.05 ").Count == (pair.Key == morale ? 0 : 1) &&
                Regex.Matches(body, @"add_food_percentage = 0\.05 ").Count == (pair.Key == morale ? 0 : 1),
                "only the expected grants, once per eligible recipient");
        }
    }

    const string PlayerScope = "(GuiScope.SetRoot(GetPlayer.MakeScope).End)";

    static void CheckTick(string section, string session, bool morale, decimal food)
    {
        string action = "GetScriptedGui('" + Eu5Grants.Key(session, morale, food) + "').";
        string trigger = section.Split('\n').Single(line => line.Contains("trigger_when"));
        string grant = section.Split('\n').Single(line => line.Contains(".Execute(")).Trim();
        Check(trigger.Contains(action + "IsValid" + PlayerScope) &&
            grant == "on_start = \"[" + action + "Execute" + PlayerScope + "]\"" &&
            grant.Contains(Eu5Grants.Invoke(session, morale, food)), "one ready scripted grant on the current player");
        Check(trigger.Contains("Not(IsGamePaused)") && trigger.Contains("GetPlayer.GetTag,'KOR'") &&
            trigger.Contains("GetPlayer.GetID") && trigger.Contains(session) &&
            trigger.Contains("hs_eu5_request_hour") && trigger.Contains("hs_eu5_retired"), "running session only");
        Check(!section.Contains("error_log") && !section.Contains("run ") && !section.Contains("ExecuteConsoleCommand") &&
            !section.Contains("add_morale") && !section.Contains("add_food_percentage"),
            "no console, inline effect or receipt on game clock ticks");
    }

    static void CheckActivation(Eu5Widget widget, string operation, bool morale, decimal food)
    {
        string ticket = Eu5Widget.Ticket();
        string request = Widget(widget.Request(ticket, operation, morale, food, Goods), "request_" + ticket);
        string trigger = request.Split('\n').Single(line => line.Contains("trigger_when"));
        string key = Eu5Grants.Key(widget.Session, morale, food);
        Check(trigger.Contains("hs_eu5_mounted_" + ticket) && request.Contains("Set('hs_eu5_clock_" + widget.Session +
            "','" + ticket + "')"), "wait for a fresh mounted clock before activation");
        Check(trigger.Contains("GetScriptedGui('" + key + "').IsValid" + PlayerScope) &&
            trigger.Contains("Not(GetVariableSystem.HasValue('hs_eu5_sent_" + widget.Session + "','" + ticket + "'))"),
            "wait for the configured grant before first dispatch " + operation);
        Check(request.Split('\n').Single(line => line.Contains("ExecuteConsoleCommand"))
            .Contains("ExecuteConsoleCommand('run " + Eu5LinkFiles.RunFile(ticket) + "')") &&
            !request.Contains(".Execute("), "the activation itself only runs the request file");
        string script = Eu5Effects.Script(Tag, ticket, operation, operation == "A10" ? 1m : food);
        Check(Regex.Matches(script, "add_morale").Count == (operation == "A10" ? 1 : 0) &&
            Regex.Matches(script, "add_food_percentage").Count == (operation == "A11" ? 1 : 0) &&
            Regex.Matches(script, "change_province_food_percentage").Count == (operation == "A11" ? 1 : 0),
            "only a newly enabled effect gets an immediate grant " + operation);
    }

    static void Repeats()
    {
        var widget = new Eu5Widget(Tag);
        string ticket = Eu5Widget.Ticket();
        CheckActivation(widget, "A10", true, 0);
        CheckActivation(widget, "A10", true, 5);
        CheckActivation(widget, "A11", false, 5);
        CheckActivation(widget, "A11", true, 5);
        CheckActivation(widget, "configure", true, 25);
        CheckActivation(widget, "configure", false, 25);
        foreach (bool hasFood in new[] { false, true })
            foreach (bool hasMorale in new[] { false, true })
            {
                if (!hasFood && !hasMorale) continue;
                string resumed = Widget(widget.Request(ticket, "configure", hasMorale, hasFood ? 25 : 0,
                    Goods, resumeClock: true), "request_" + ticket);
                Check(resumed.Contains("Set('hs_eu5_morale_hour',GetDateStringWithHour)") == hasMorale &&
                    resumed.Contains("Set('hs_eu5_food_date',GetDateString)") == hasFood &&
                    resumed.Contains("Set('hs_eu5_request_hour',GetDateStringWithHour)") &&
                    !resumed.Contains(".Execute("), "resuming uses the loaded game clock without granting a bonus");
            }
        Reject(() => widget.Request(ticket, "A10", true, 0, Goods, resumeClock: true),
            "only reconfiguration may restore the game clock");
        string today = "GetVariableSystem.HasValue('hs_eu5_food_date',GetDateString)";
        string hour = "GetVariableSystem.HasValue('hs_eu5_morale_hour',GetDateStringWithHour)";
        string both = widget.RepeatBody(true, 5, ticket);
        Check(!both.Contains("ExecuteConsoleCommand") && both.Contains("hs_eu5_mounted_" + ticket) &&
            !both.Contains("hs_eu5_sent_"), "clock independent of the last user command");
        Structure(both);
        string daily = Widget(both, "food"), hourly = Widget(both, "morale");
        Check(daily.Contains("Not(" + today + ")") && hourly.Contains(today) &&
            !hourly.Contains("Not(" + today + ")") && hourly.Contains("Not(" + hour + ")"), "exclusive tick conditions");
        Check(daily.Contains("Set('hs_eu5_morale_hour',GetDateStringWithHour)") &&
            daily.Contains("Set('hs_eu5_food_date',GetDateString)"), "both clocks accounted for");
        CheckTick(daily, widget.Session, true, 5);
        CheckTick(hourly, widget.Session, true, 0);
        string food = widget.RepeatBody(false, 25, ticket);
        Check(!food.Contains("hs_eu5_morale_hour") && !food.Contains("name = \"hs_morale\""), "only food");
        CheckTick(Widget(food, "food"), widget.Session, false, 25);
        string morale = widget.RepeatBody(true, 0, ticket);
        Check(!morale.Contains("hs_eu5_food_date") && !morale.Contains("name = \"hs_food\""), "only morale");
        CheckTick(Widget(morale, "morale"), widget.Session, true, 0);
        Reject(() => widget.Request(ticket, "pulse", true, 25, Goods), "no legacy heartbeat request");
        Check(!Eu5Effects.Script(Tag, ticket, "configure", 25).Contains("add_food_percentage"), "editing does not supply");
    }

    static string LocationRow(string ticket, string identifier)
    {
        return "[12:01:02][jomini_effect_impl.cpp:479]: run/" + Eu5LinkFiles.RunFile(ticket) +
            ":2: HX5_" + ticket + "_land_" + identifier + "\r\n";
    }

    static string ScanEnd(string ticket)
    {
        return "[12:01:02][jomini_effect_impl.cpp:495]: run/" + Eu5LinkFiles.RunFile(ticket) +
            ":3: HX5_" + ticket + "_scanned\r\n";
    }

    static Eu5Location SelectedLocation()
    {
        string ticket = Eu5Widget.Ticket();
        return Eu5Location.Parse(LocationRow(ticket, "9658_fushun_liaoyang") + ScanEnd(ticket), ticket);
    }

    static void CheckLocalCleanup(string text, string reason)
    {
        Structure(text);
        int site = text.IndexOf("var:hexshift_cap_site ?= {", StringComparison.Ordinal);
        int strength = text.IndexOf("location_modifier_strength", StringComparison.Ordinal);
        int remove = text.IndexOf("remove_location_modifier = increased_kephale_support", StringComparison.Ordinal);
        Check(site >= 0 && strength > site && remove > strength &&
            text.Contains("var:hexshift_cap_session") && text.Contains("var:hexshift_cap_token") &&
            text.Contains("var:hexshift_cap_size") && text.Contains("hexshift_cap_owner") &&
            text.Contains("has_location_modifier = increased_kephale_support") &&
            !text.Contains("add_location_modifier") && !text.Contains("add_country_modifier") &&
            !text.Contains("change_control = ") && !text.Contains("every_owned_location"),
            "only clear the recorded site with matching session and strength on " + reason);
    }

    static void LocalControlCap()
    {
        const string id = "control_cap";
        var widget = new Eu5Widget(Tag);
        var location = SelectedLocation();
        string ticket = Eu5Widget.Ticket(), session = widget.Session;
        Reject(() => Eu5Effects.Script(Tag, ticket, id, 125, null, null, 0, session),
            "no implicit country boost without a selected location");
        Reject(() => Eu5Effects.Script(Tag, ticket, id, 125, null, null, 0, null, location),
            "a local effect must belong to a session");
        Reject(() => Eu5Effects.Script(Tag, ticket, id, 125, null, null, 0, "invalid", location),
            "invalid local cap session");
        Reject(() => Eu5Effects.Script(Tag, ticket, id, 0), "no unbound local disable");
        Reject(() => Eu5Effects.Script(Tag, ticket, id, 125, null, null, 1, session, location),
            "no location on a country-wide boost");
        foreach (int bad in new[] { -1, 2 })
        {
            Reject(() => Eu5Effects.Script(Tag, ticket, id, 125, null, null, bad, session), "unknown cap target");
            Reject(() => Eu5Effects.Script(Tag, ticket, id, 0, null, null, bad, session), "unknown cap disable target");
        }
        Reject(() => Eu5Effects.Script(Tag, ticket, "monthly_control", 1, null, null, 0, session, location),
            "no location on another modifier");
        Reject(() => widget.Request(ticket, "monthly_control", false, 0, Goods, null, true, location),
            "no location widget on another modifier");

        string on = Eu5Effects.Script(Tag, ticket, id, 125, null, null, 0, session, location);
        Structure(on);
        string edit = Eu5Effects.Script(Tag, ticket, id, 130, null, null, 0, session, location, true);
        Structure(edit);
        Check(!edit.Contains("hs_saved_token") && on.Contains("hs_saved_token") &&
            edit.Contains("owner = root controller = root") && edit.Contains("var:hexshift_cap_site = location:fushun_liaoyang") &&
            edit.Contains("location_modifier_strength") && edit.Contains("add_location_modifier") &&
            !edit.Contains("add_country_modifier"), "a live edit cannot reclaim a saved or foreign site");
        Check(on.Contains(Eu5Effects.Country(Tag)) && on.Contains("owner = root controller = root") &&
            on.Contains("location:fushun_liaoyang") && !on.Replace("location:fushun_liaoyang", "").Contains("location:") &&
            !on.Contains("ordered_owned_location") && !on.Contains("every_owned_location") &&
            !on.Contains("add_country_modifier") && !on.Contains("global_max_control") &&
            !on.Contains("change_control = "), "local cap affects one controlled site and leaves current control alone");
        Check(on.Contains("add_location_modifier") && on.Contains("increased_kephale_support") &&
            on.Contains("has_location_modifier") && on.Contains("location_modifier_strength") &&
            on.Contains("12.5") && on.Contains("modifier:local_max_control") &&
            on.Contains("recalculate_immediately = yes"), "125 percentage points use a verified 12.5 local strength");
        foreach (string marker in new[] { "site", "token", "size", "owner", "session" })
            Check(on.Contains("name = hexshift_cap_" + marker), "store local cap " + marker);

        string request = widget.Request(ticket, id, false, 0, Goods, null, true, location);
        Structure(request);
        Check(request.Contains("IsLateralViewOpenedWithParams('location','location = 9658')") &&
            request.Contains("GetLocationByKey('fushun_liaoyang').GetId") &&
            request.Contains("_location_changed") && request.Contains("IsGamePaused") &&
            request.Contains("run " + Eu5LinkFiles.RunFile(ticket)), "reconfirm the open site before increasing its cap");
        string offRequest = widget.Request(ticket, id, false, 0, Goods, null, true);
        Check(!offRequest.Contains("IsLateralViewOpened") && !offRequest.Contains("GetLocationByKey") &&
            !offRequest.Contains("_select_location"), "turn off without reopening the location panel");
        string off = Eu5Effects.Script(Tag, ticket, id, 0, null, null, 0, session);
        string release = Eu5Effects.Script(Tag, ticket, "release", 0, null, new[] { Eu5LocalCap.Tracking }, 0, session);
        CheckLocalCleanup(off, "manual disable");
        CheckLocalCleanup(release, "disconnect");
        CheckLocalCleanup(Eu5Stock.Retire(Tag, session), "player switch");
        Check(on.Contains("var:hexshift_cap_site = location:fushun_liaoyang") &&
            on.Contains("name = hs_saved_token value = var:hexshift_cap_token") &&
            on.Contains("var:hexshift_cap_session = scope:hs_saved_token") &&
            on.Contains("var:hexshift_cap_owner = scope:hs_cap_origin") &&
            on.Contains("var:hexshift_cap_size >= 0.1 var:hexshift_cap_size <= 20") &&
            on.Contains("location_modifier_strength = { modifier = increased_kephale_support value = var:hexshift_cap_size }"),
            "manual resume requires matching site, saved session, player, and exact strength");
        Check(!off.Contains("hs_saved_token") && !release.Contains("hs_saved_token") &&
            !Eu5Stock.Retire(Tag, session).Contains("hs_saved_token") &&
            !Eu5Effects.Script(Tag, ticket, "hello", 0).Contains("hexshift_cap_"),
            "never take over a previous session when connecting, disconnecting, or switching country");
        Check(!off.Contains("remove_country_modifier") && !release.Contains("remove_country_modifier") &&
            !off.Contains("location:fushun_liaoyang") && !release.Contains("location:fushun_liaoyang"),
            "local cleanup is independent of both current selection and country modifiers");
        string countryOff = Eu5Effects.Script(Tag, ticket, id, 0, null, null, 1, session);
        Check(countryOff.Contains("remove_country_modifier") && !countryOff.Contains("remove_location_modifier"),
            "country disable cannot clear a local cap");
    }

    static void SiteWatch()
    {
        var widget = new Eu5Widget(Tag);
        var site = SelectedLocation();
        string session = widget.Session, ticket = Eu5Widget.Ticket();
        string first = widget.Request(ticket, "control_cap", true, 5, Goods, null, true, site);
        string place = "GetLocationByKey('" + site.Tag + "')";
        string watcher = "lost_" + session;
        string mounted = widget.RepeatBody(true, 5, ticket, site);
        Check(Widget(mounted, "morale").Contains("Or(And(" + place) &&
            Widget(mounted, "food").Contains("HasValue('hs_eu5_lost','" + ticket + "')") &&
            Widget(first, watcher).Contains("Set('hs_eu5_lost','" + ticket + "')"),
            "a lost site gets its own frame before the deferred midnight tick");
        widget.ActiveSite = site;
        var other = Eu5Location.Parse(LocationRow(ticket, "9661_qinhe") + ScanEnd(ticket), ticket);
        string elsewhere = widget.Request(ticket, "raise_control", false, 0, Goods, null, true, other);
        foreach (string text in new[] { first, widget.Idle(), widget.Request(ticket, "configure", true, 5, Goods, null, true), elsewhere })
        {
            string loss = Widget(text, watcher);
            Check(loss.Contains("Not(And(" + place + ".GetOwner.IsPlayer," + place + ".GetController.IsPlayer))") &&
                loss.Contains("HasValue('hs_eu5_session','" + session + "')") && loss.Contains("GetPlayer.GetID") &&
                !loss.Contains("IsLateralViewOpened") && !loss.Contains("IsGamePaused") && !loss.Contains("qinhe"),
                "loss of either ownership or control is watched on the original site, even during another request");
            Check(loss.Contains("run " + Eu5LinkFiles.RunFile(session)) && !loss.Contains(Eu5LinkFiles.RunFile(ticket)) &&
                !loss.Contains("on_finish"), "reacquiring the site must not replay the boost");
        }
        widget.ActiveSite = null;
        Check(!widget.Idle().Contains(watcher) && !widget.Request(ticket, "configure", true, 5, Goods, null, true).Contains(watcher),
            "other active effects cannot rearm an expired site");

        string retire = Eu5Stock.Retire(Tag, session);
        int at = retire.IndexOf("if = { limit = { " + Eu5Effects.Country(Tag), StringComparison.Ordinal);
        Check(at >= 0, "site loss has its own human player guard");
        string local = retire.Substring(at);
        CheckLocalCleanup(local, "loss of ownership or control");
        Check(local.Contains("var:hexshift_cap_site = { NOT = { AND = { owner = root controller = root } } }") &&
            local.Contains(Eu5LocalCap.Bound(Eu5Stock.SessionId(session))) && !local.Contains("remove_country_modifier") &&
            local.Contains("HX5_" + session + "_site_retained") && local.Contains("HX5_" + session + "_site_lost"),
            "the game rechecks the lost site before clearing only the bound local modifier");
    }

    static void CleanupReceipts()
    {
        string session = Eu5Widget.Ticket(), old = Eu5Widget.Ticket();
        Func<string, string> row = code => ScanEnd(session).Replace("_scanned", "_" + code);
        string lost = row("site_lost"), kept = row("site_retained"), retired = row("retired"), retained = row("retained");
        string foreign = ScanEnd(old).Replace("_scanned", "_site_lost");
        string inline = lost.Replace("run/" + Eu5LinkFiles.RunFile(session), "");
        Check(Eu5Link.ParseCleanup(foreign + inline + row("on") + retired + lost.TrimEnd(), session, true) == null &&
            Eu5Link.ParseCleanup(kept + lost, session, false) == null, "only complete receipts from the matching cleanup file count");
        string events = kept + kept + retained + lost + retired;
        Check(Eu5Link.ParseCleanup(events, session, true) == "site_lost" &&
            Eu5Link.ParseCleanup(events, session, false) == "retired", "site loss and later country retirement can share a session");
        Check(Eu5Link.ParseCleanup(events + kept, session, true) == "site_retained" &&
            Eu5Link.ParseCleanup(events + retained, session, false) == "retained", "latest matching result wins after reactivation");
    }

    static void MapSelection()
    {
        string t = Eu5Widget.Ticket(), other = Eu5Widget.Ticket();
        string file = "run/" + Eu5LinkFiles.RunFile(t);
        string row = LocationRow(t, "9658_fushun_liaoyang"), end = ScanEnd(t);
        Check(Eu5Location.Parse(row, t) == null && Eu5Location.Parse(row + end.TrimEnd(), t) == null,
            "wait for the complete scan receipt");
        Check(Eu5Location.Parse(row + end, other) == null &&
            Eu5Location.Parse(row + end.Replace(file, "other.txt"), t) == null, "ignore unrelated scan completion");
        string noise = LocationRow(other, "9659_hetu_ala") + ScanEnd(other);
        var location = Eu5Location.Parse(noise + row + end, t);
        Check(location != null && location.Id == "9658" && location.Tag == "fushun_liaoyang",
            "resolve one selected location from this request");
        var mixed = Eu5Location.Parse((LocationRow(t, "5733_trgoviste_SER") + end).Replace("\r\n", "\n"), t);
        Check(mixed != null && mixed.Tag == "trgoviste_SER", "preserve mixed-case map keys");
        Reject(() => Eu5Location.Parse(end, t), "no selected location");
        Reject(() => Eu5Location.Parse(row + row + end, t), "duplicate location");
        Reject(() => Eu5Location.Parse(row + LocationRow(t, "9659_hetu_ala") + end, t), "ambiguous location");
        Reject(() => Eu5Location.Parse(end + row, t), "selection after scan completion");
        Reject(() => Eu5Location.Parse(row + end + end, t), "duplicate scan completion");
        Reject(() => Eu5Location.Parse(row.Replace(file, "other.txt") + end, t), "wrong selection source");
        foreach (string bad in new[] { "0_qinhe", "09661_qinhe", "-1_qinhe", "999999999999999_qinhe", "9661_",
            "9661_qinhe }", "9661_../qinhe", "9661_qinhe' ", "9661_" + new string('x', 65) })
            Reject(() => Eu5Location.Parse(LocationRow(t, bad) + end, t), "invalid map identifier " + bad);

        var widget = new Eu5Widget(Tag);
        string scan = Eu5Effects.Script(Tag, t, "pick_location", 0);
        string request = widget.Request(t, "pick_location", false, 0, Goods);
        Structure(scan);
        Structure(request);
        Check(scan.Contains(Eu5Effects.Country(Tag)) && scan.Contains("owner = root controller = root") &&
            scan.Contains("IsLateralViewOpenedWithParams('location'") && scan.Contains("THIS.GetLocation.GetId") &&
            scan.Contains("THIS.GetLocation.GetTag") && scan.Contains("_land_") && scan.Contains("_scanned") &&
            !scan.Contains("change_control = ") && !scan.Contains("set_variable = ") && !scan.Contains("add_country_modifier"),
            "map selection is read only");
        Check(request.Contains("IsLateralViewOpened('location')") && request.Contains("_select_location") &&
            request.Contains("IsGamePaused") && request.Contains("run " + Eu5LinkFiles.RunFile(t)), "open location required to scan");
        Reject(() => Eu5Effects.Script(Tag, t, "raise_control", 5, null, null, 2), "never fall back to automatic selection");
        Reject(() => Eu5Effects.Script(Tag, t, "raise_control", 5, null, null, 0, widget.Session, location), "no selection on automatic mode");
        Reject(() => widget.Request(t, "B8", false, 0, Goods, "iron", false, location), "no map target on goods");
        string action = Eu5Effects.Script(Tag, other, "raise_control", 5, null, null, 2, widget.Session, location);
        string apply = widget.Request(other, "raise_control", false, 0, Goods, null, false, location);
        Structure(action);
        Structure(apply);
        Check(apply.Contains("IsLateralViewOpenedWithParams('location','location = 9658')") &&
            apply.Contains("GetLocationByKey('fushun_liaoyang').GetId") &&
            apply.Contains("_location_changed") && apply.Contains("IsGamePaused") &&
            apply.Contains("run " + Eu5LinkFiles.RunFile(other)), "recheck the same map selection before applying");
        Check(action.Contains("location:fushun_liaoyang") && action.Contains("owner = root controller = root") &&
            action.Contains("local_control < max_control") && action.Contains("value = local_control add = 0.05 max = max_control") &&
            action.Contains("change_control = ") && action.Contains("local_control = scope:hs_control_expected") &&
            action.Contains("_no_control_cap") && action.Contains("_foreign_location") && action.Contains("_at_limit") &&
            !action.Contains("ordered_owned_location") && !action.Contains("every_owned_location"),
            "limit recovery to the selected owned and controlled location");
        Eu5Link.CheckReply("pick_location", 0, "scanned");
        Reject(() => Eu5Link.CheckReply("raise_control", 5, "foreign_location"), "no foreign land");
        foreach (string result in new[] { "select_location", "location_changed" })
        {
            string failure = end.Replace("_scanned", "_" + result);
            Check(Eu5Link.Parse(failure.Replace(file, ""), t) == result && Eu5Link.Parse(failure, t) == null,
                "only the widget can reject a changed selection");
            Reject(() => Eu5Link.CheckReply("raise_control", 5, result), "selection failure " + result);
        }
    }

    static void Receipts()
    {
        string t = Eu5Widget.Ticket();
        string file = "run/" + Eu5LinkFiles.RunFile(t);
        string line = "[12:01:02][jomini_effect_impl.cpp:495]: " + file + ":3: HX5_" + t + "_on\r\n";
        Check(Eu5Link.Parse(line, t) == "on", "valid receipt");
        Check(Eu5Link.Parse(line.TrimEnd(), t) == null, "partial write");
        Check(Eu5Link.Parse(line, Eu5Widget.Ticket()) == null, "old receipt");
        Check(Eu5Link.Parse(line.Replace(file, "other.txt"), t) == null, "unexpected source");
        Check(Eu5Link.Parse(line.Replace(file, ""), t) == null, "inline success");
        Check(Eu5Link.Parse(line.Replace("impl.cpp", "other.cpp"), t) == null, "unrelated log line");
        string inline = line.Replace(file, "").Replace("_on", "_pick_iron");
        Check(Eu5Link.Parse(inline, t) == "pick_iron", "selected good");
        string tick = inline.Replace("_pick_iron", "_tick");
        Check(Eu5Link.Parse(tick, t) == null && Eu5Link.Parse(line.Replace("_on", "_alive"), t) == null,
            "ignore obsolete automatic check replies");
        Eu5Link.CheckReply("configure", 25, "configured");
        Check(Eu5Link.Parse(line.Replace("_on", "_select"), t) == null, "file cannot select a good");
        Reject(() => Eu5Link.Parse(line + line, t), "duplicate receipt");
        Eu5Link.CheckReply("hello", 0, "ready");
        Eu5Link.CheckReply("A16", 5, "on");
        Eu5Link.CheckReply("A16", 0, "off");
        Eu5Link.CheckReply("control_cap", 125, "on");
        Eu5Link.CheckReply("control_cap", 0, "off");
        Reject(() => Eu5Link.CheckReply("control_cap", 125, "occupied"), "do not replace foreign control modifiers");
        try
        {
            Eu5Link.CheckReply("raise_control", 5, "no_control_cap");
            throw new Exception("Expected refusal for a zero control cap");
        }
        catch (InvalidOperationException e)
        {
            Check(e.Message.Contains("최대 지배도 보정"), "zero cap points to the cap adjustment");
        }
        Reject(() => Eu5Link.CheckReply("raise_control", 5, "partial_control"), "partial control recovery is not success");
        foreach (string reply in new[] { "occupied", "pause", "select", "shared", "full", "partial", "unchecked", "ready" })
            Reject(() => Eu5Link.CheckReply("A12", 50, reply), reply);
    }

    static void ReplyLog(string doc)
    {
        string path = Path.Combine(doc, "replies.log");
        string ticket = Eu5Widget.Ticket(), row = ScanEnd(ticket).Replace("_scanned", "_ready");
        var utf8 = new UTF8Encoding(false);
        Reject(() => { using (new Eu5ReplyReader(path, ticket, false)) { } }, "require a log for player actions");
        using (var reader = new Eu5ReplyReader(path, ticket, true))
        {
            Check(reader.Read() == null && reader.Timeout().Message.Contains("로그 없음"), "wait for the first log");
            File.WriteAllText(path, row, Encoding.UTF8);
            Check(reader.Read() == "ready", "late-created log with UTF-8 BOM");
        }
        using (var locked = File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        using (var reader = new Eu5ReplyReader(path, ticket, true))
        {
            Check(reader.Read() == null && reader.Timeout().Message.Contains("로그 잠김"), "temporary sharing violation");
            locked.Dispose();
            File.WriteAllText(path, row, utf8);
            Check(reader.Read() == "ready", "recover when log is unlocked");
        }
        File.WriteAllBytes(path, Encoding.UTF8.GetPreamble());
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.AppendAllText(path, row, utf8);
            Check(reader.Read() == "ready", "BOM before the first message");
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            using (var writer = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite))
            {
                writer.Lock(0, writer.Length);
                Check(reader.Read() == null && reader.Timeout().Message.Contains("로그 잠김"), "defer a locked byte range");
                writer.Unlock(0, writer.Length);
            }
            File.AppendAllText(path, row, utf8);
            Check(reader.Read() == "ready", "same request survives a temporary read lock");
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            string detail = reader.Timeout().Message;
            Check(reader.Read() == null && detail.Contains("응답 없음") && !detail.Contains(ticket) &&
                !detail.Contains(path), "ignore existing messages and keep diagnostics private");
            File.AppendAllText(path, new string('한', 120000) + row + ScanEnd(Eu5Widget.Ticket()) +
                row.Replace(Eu5LinkFiles.RunFile(ticket), "other.txt"), utf8);
            Check(reader.Read() == null && reader.Timeout().Message.Contains("대량 로그") && reader.Start > 0,
                "skip noise, long-line suffix, wrong ticket and wrong source without confusing volume with truncation");
            byte[] bytes = utf8.GetBytes(row.Replace("12:01:02", "시각"));
            using (var writer = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.Read))
            {
                writer.Write(bytes, 0, 2);
                writer.Flush();
                Check(reader.Read() == null, "partial UTF-8");
                writer.Write(bytes, 2, bytes.Length - 3);
                writer.Flush();
                Check(reader.Read() == null, "partial CRLF");
                writer.WriteByte((byte)'\n');
                writer.Flush();
                Check(reader.Read() == "ready", "resume a fragmented line");
            }
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.AppendAllText(path, row.TrimEnd(), utf8);
            Check(reader.Read() == null, "pending before truncation");
            File.WriteAllText(path, "\n", utf8);
            Check(reader.Read() == null && reader.Start == 0 && reader.Timeout().Message.Contains("로그 잘림"),
                "do not join fragments across truncation");
            File.AppendAllText(path, row, utf8);
            Check(reader.Read() == "ready", "resume after truncation");
        }
        File.WriteAllText(path, new string('a', 512) + "\n", utf8);
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.WriteAllText(path, row + new string('b', 1024) + "\n", utf8);
            Check(reader.Read() == "ready" && reader.Start == 0, "truncate and regrow between samples");
        }
        File.WriteAllText(path, new string('z', row.Length), utf8);
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.Move(path, path + ".1");
            Check(reader.Read() == null, "tolerate a rename gap");
            File.WriteAllText(path, row, utf8);
            Check(reader.Read() == "ready" && reader.Timeout().Message.Contains("로그 교체") &&
                reader.Start == 0, "same-size replacement under the original name");
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.AppendAllText(path, row, utf8);
            File.Move(path, path + ".2");
            File.WriteAllText(path, "new\n", utf8);
            Check(reader.Read() == "ready", "drain the old handle after rename");
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.AppendAllText(path, row, utf8);
            File.Move(path, path + ".3");
            File.WriteAllText(path, row, utf8);
            Reject(() => reader.Read(), "duplicates across old and new logs");
        }
        using (var reader = new Eu5ReplyReader(path, ticket, false))
        {
            File.AppendAllText(path, row + new string('x', 1024 * 1024) + "\n" + row, utf8);
            Check(reader.Read() == null, "yield while a burst is still pending");
            Reject(() => reader.Read(), "duplicates across batches of the same burst");
        }
    }

    static void ExchangeLog(Eu5LinkFiles files, string run)
    {
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Instance;
        int validations = 0;
        Action validate = () => ++validations;
        File.WriteAllText(files.Log, "before\n");
        using (var link = (Eu5Link)typeof(Eu5Link).GetConstructors(flags).Single().Invoke(new object[] { files, Tag, validate }))
        {
            // Use the real exchange, replacing only the game's log writer.
            var request = link.Apply("B6", 1, CancellationToken.None);
            string script = Directory.GetFiles(run).Single();
            string ticket = Regex.Match(Path.GetFileName(script), @"[a-f0-9]{32}").Value;
            File.Move(files.Log, files.Log + ".previous");
            File.WriteAllText(files.Log, new string('x', 300000) + "\n" + ScanEnd(ticket).Replace("_scanned", "_leaders"));
            request.GetAwaiter().GetResult();
            Check(validations == 2 && !link.Stale && !File.Exists(script), "one action despite a roll and heavy output");

            using (var stop = new CancellationTokenSource())
            {
                request = link.Apply("B6", 1, stop.Token);
                stop.Cancel();
                try { request.GetAwaiter().GetResult(); throw new Exception("Expected a cancelled exchange"); }
                catch (OperationCanceledException) { }
                Check(validations == 3 && link.Stale && !Directory.EnumerateFiles(run).Any(),
                    "discard an uncertain action without replay on cancellation");
            }
            var retry = link.Recover(CancellationToken.None);
            string hello = Directory.GetFiles(run).Single();
            string challenge = Regex.Match(Path.GetFileName(hello), @"[a-f0-9]{32}").Value;
            Check(challenge != ticket && File.ReadAllText(hello).Contains("HX5_" + challenge + "_ready") &&
                !File.ReadAllText(hello).Contains("create_character"), "retry issues a new hello, not an action");
            File.AppendAllText(files.Log, ScanEnd(ticket).Replace("_scanned", "_leaders") +
                ScanEnd(challenge).Replace("_scanned", "_ready"));
            retry.GetAwaiter().GetResult();
            Check(!link.Stale && !File.Exists(hello) && validations == 5,
                "a fresh receipt restores a stale link and ignores the late result");
        }
    }

    static void ResumeGrants(Eu5LinkFiles files, string run, string window, string overlay, string grants)
    {
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Instance;
        Action validate = () => { };
        using (var link = (Eu5Link)typeof(Eu5Link).GetConstructors(flags).Single().Invoke(new object[] { files, Tag, validate }))
        {
            using (var cancel = new CancellationTokenSource())
            {
                var cancelled = link.ResumeClock(true, 70, cancel.Token);
                cancel.Cancel();
                try { cancelled.GetAwaiter().GetResult(); throw new Exception("Expected cancellation during registration"); }
                catch (OperationCanceledException) { }
                Check(!link.Stale && !File.Exists(grants) && !File.Exists(overlay),
                    "early resume cancellation leaves no grant definitions or armed timer");
            }
            File.WriteAllText(overlay, "other mod");
            Reject(() => link.ResumeClock(true, 70, CancellationToken.None).GetAwaiter().GetResult(),
                "a foreign overlay must prevent first activation");
            Check(!link.Stale && !link.Morale && link.Food == 0 && !File.Exists(grants) &&
                File.ReadAllText(overlay) == "other mod" && !Directory.GetFiles(run, "hexshift_eu5_*.txt").Any(),
                "refused mount preserves unrelated features and never sends an activation");
            File.Delete(overlay);
            var resume = link.ResumeClock(true, 70, CancellationToken.None);
            Check(SpinWait.SpinUntil(() => Directory.GetFiles(run, "hexshift_eu5_*.txt").Length == 1 ||
                resume.IsCompleted, 6000), "resume is bounded");
            if (resume.IsFaulted) resume.GetAwaiter().GetResult();
            string script = Directory.GetFiles(run, "hexshift_eu5_*.txt").Single();
            string ticket = Regex.Match(Path.GetFileName(script), @"[a-f0-9]{32}").Value;
            string body = File.ReadAllText(script);
            Check(body.Contains("HX5_" + ticket + "_configured") && !body.Contains("add_morale") &&
                !body.Contains("add_food_percentage") && !body.Contains("change_province_food_percentage") &&
                !link.Morale && link.Food == 0, "wait for the real configure receipt without immediate delivery");
            File.AppendAllText(files.Log, ScanEnd(ticket).Replace("_scanned", "_configured"));
            resume.GetAwaiter().GetResult();
            Check(link.Morale && link.Food == 70 && link.MaintainRepeats(), "both timers armed after configure");
            string clock = File.ReadAllText(overlay);
            Check(clock.Contains("GetScriptedGui(") && !clock.Contains("ExecuteConsoleCommand"),
                "resume mounts only the game-clock actions");
            string request = Widget(File.ReadAllText(window), "request_" + ticket);
            Check(request.Contains("Set('hs_eu5_morale_hour',GetDateStringWithHour)") &&
                request.Contains("Set('hs_eu5_food_date',GetDateString)"), "do not repay a loaded day or hour");
            Reject(() => link.ResumeClock(true, 70, CancellationToken.None).GetAwaiter().GetResult(),
                "no double resume");
            var mountedAt = File.GetLastWriteTimeUtc(overlay);
            var userAction = link.Apply("B6", 1, CancellationToken.None);
            string actionTicket = Regex.Match(Path.GetFileName(Directory.GetFiles(run, "hexshift_eu5_*.txt").Single()),
                @"[a-f0-9]{32}").Value;
            File.AppendAllText(files.Log, ScanEnd(actionTicket).Replace("_scanned", "_leaders"));
            userAction.GetAwaiter().GetResult();
            Check(File.GetLastWriteTimeUtc(overlay) == mountedAt && File.ReadAllText(overlay) == clock &&
                !File.ReadAllText(window).Contains("Set('hs_eu5_clock_"), "other commands leave the clock untouched");
            var disable = link.Apply("A10", 0, CancellationToken.None);
            string disableTicket = Regex.Match(Path.GetFileName(Directory.GetFiles(run, "hexshift_eu5_*.txt").Single()),
                @"[a-f0-9]{32}").Value;
            File.AppendAllText(files.Log, ScanEnd(disableTicket).Replace("_scanned", "_off"));
            disable.GetAwaiter().GetResult();
            string partial = File.ReadAllText(overlay);
            Check(!link.Morale && link.Food == 70 && partial.Contains(disableTicket) &&
                !partial.Contains(ticket) && partial.Contains("hs_food") && !partial.Contains("hs_morale"),
                "turning off morale keeps only the active food clock");
            var release = link.Release();
            string stop = Directory.GetFiles(run, "hexshift_eu5_*.txt").Single();
            string stopTicket = Regex.Match(Path.GetFileName(stop), @"[a-f0-9]{32}").Value;
            File.AppendAllText(files.Log, ScanEnd(stopTicket).Replace("_scanned", "_off"));
            release.GetAwaiter().GetResult();
            Check(!link.Morale && link.Food == 0 && !File.Exists(overlay) &&
                !File.ReadAllText(window).Contains("GetScriptedGui("),
                "release resumed timers normally");
        }
    }

    static async Task LocationLog(string doc)
    {
        string logs = Directory.CreateDirectory(Path.Combine(doc, "logs")).FullName;
        string error = Path.Combine(logs, "error.log"), debug = Path.Combine(logs, "debug.log");
        var utf8 = new UTF8Encoding(false);
        string old = Eu5Widget.Ticket();
        File.WriteAllText(debug, LocationRow(old, "9659_hetu_ala") + ScanEnd(old), utf8);

        // The last byte read can precede consumption of the final buffered characters.
        string noise = new string('한', 10000) + new string('x', 7000) + "\r\n";
        var selected = await Eu5Location.Resolve(error, ticket => {
            File.AppendAllText(debug, noise + LocationRow(ticket, "9658_fushun_liaoyang") +
                ScanEnd(ticket) + "다른 게임 로그\r\n", utf8);
            return Task.FromResult("scanned");
        }, CancellationToken.None);
        Check(selected.Id == "9658" && selected.Tag == "fushun_liaoyang", "drain multibyte debug log past 16 KiB");

        // Complete the request synchronously. Resolve must yield for the missing
        // suffix, so the writer needs no sleep or race against a fixed deadline.
        string suffix = null;
        var pending = Eu5Location.Resolve(error, ticket => {
            string end = ScanEnd(ticket);
            suffix = end.Substring(end.Length - 5);
            File.AppendAllText(debug, LocationRow(ticket, "9661_qinhe") + end.Substring(0, end.Length - 5), utf8);
            return Task.FromResult("scanned");
        }, CancellationToken.None);
        Check(!pending.IsCompleted, "partial endpoint cannot complete a map request");
        File.AppendAllText(debug, suffix + "다음 줄\r\n", utf8);
        var resumed = await pending;
        Check(resumed.Id == "9661" && resumed.Tag == "qinhe", "resume a split scan endpoint");

        foreach (bool duplicate in new[] { false, true })
        {
            try
            {
                await Eu5Location.Resolve(error, ticket => {
                    string row = LocationRow(ticket, "9658_fushun_liaoyang");
                    File.AppendAllText(debug, (duplicate ? row + row : LocationRow(ticket, "9658_bad }")) +
                        ScanEnd(ticket), utf8);
                    return Task.FromResult("scanned");
                }, CancellationToken.None);
                throw new Exception("Accepted an invalid or duplicate location");
            }
            catch (InvalidDataException) { ++checks; }
        }
    }

    static void SiteLossPoll(Eu5LinkFiles files)
    {
        // Seed an already-confirmed effect in a private, temporary profile.
        // Bypass Connect so no game, timeout, or simulated UI is needed.
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Instance;
        Action unexpected = () => { throw new Exception("site loss polling must not issue a game action"); };
        using (var link = (Eu5Link)typeof(Eu5Link).GetConstructors(flags).Single().Invoke(new object[] { files, Tag, unexpected }))
        {
            var widget = (Eu5Widget)typeof(Eu5Link).GetField("widget", flags).GetValue(link);
            var touched = (HashSet<string>)typeof(Eu5Link).GetField("touched", flags).GetValue(link);
            widget.ActiveSite = SelectedLocation();
            touched.Add(Eu5LocalCap.Tracking);
            touched.Add("monthly_control");
            Func<string, string> row = code => ScanEnd(widget.Session).Replace("_scanned", "_" + code);
            File.WriteAllText(files.Log, row("site_retained") + row("site_lost").TrimEnd(), new UTF8Encoding(false));
            Check(!link.SiteLost() && widget.ActiveSite != null && touched.Contains(Eu5LocalCap.Tracking),
                "pending or incomplete cleanup does not disable the selected cap");
            File.AppendAllText(files.Log, "\r\n");
            Check(link.SiteLost() && widget.ActiveSite == null && touched.SetEquals(new[] { "monthly_control" }),
                "a confirmed loss clears only the local cap, leaving country effects tracked");
            Check(!link.SiteLost(), "the first loss is reported once");

            // A new, manually enabled effect in the same session must not
            // consume the previous loss again.
            widget.ActiveSite = SelectedLocation();
            touched.Add(Eu5LocalCap.Tracking);
            Check(!link.SiteLost(), "the old receipt cannot disable a reactivated site");
            File.AppendAllText(files.Log, row("site_retained") + row("site_lost") + row("retired"));
            Check(link.SiteLost() && !link.SiteLost(), "a second loss is recognized exactly once");
            Check(link.ConfirmRetirement(), "earlier site receipts cannot mask subsequent country retirement");
        }
    }

    static void RepeatFiles(Eu5LinkFiles files, string window)
    {
        var widget = new Eu5Widget(Tag) { ActiveSite = SelectedLocation() };
        string session = widget.Session, ticket = Eu5Widget.Ticket();
        string text = widget.Request(ticket, "A11", true, 100, Goods, null, true);
        files.ArmRetirement(Tag, session);
        files.ArmRepeats(session);
        files.Write(ticket, null, text);
        byte[] before = File.ReadAllBytes(window);
        DateTime written = File.GetLastWriteTimeUtc(window);
        for (int i = 0; i < 81; i++) Check(files.RenewRepeats(), "local renewal");
        Eu5LinkFiles.Expire(window, Eu5Widget.Ticket());
        Check(File.GetLastWriteTimeUtc(window) == written && File.ReadAllBytes(window).SequenceEqual(before),
            "no update during continuous play, no other session can expire it");
        Reject(() => Eu5LinkFiles.CheckRepeatPath(Path.Combine(Path.GetDirectoryName(window), "existing.gui")),
            "only the dedicated temporary widget can expire");
        Eu5LinkFiles.Expire(window, session);
        string idle = File.ReadAllText(window);
        Check(idle.Contains("hs_lost_" + session) && !idle.Contains("GetScriptedGui(") && !idle.Contains("hs_request_") &&
            idle.Contains("hs_retire_") && idle.Contains("hs_lost_"), "expiry preserves cleanup but cannot repeat a grant");
        files.Restore(widget);
        files.ArmRepeats(session);
        files.Write(ticket, null, text);
        files.Restore();
        string disarmed = File.ReadAllText(window);
        Check(!disarmed.Contains("ExecuteConsoleCommand") && !disarmed.Contains("GetScriptedGui("), "normal disarm");
    }

    // The source and all VFS paths are synthetic. Pin only the test instance
    // to this fixture, so an arbitrary replacement still fails validation.
    static readonly byte[] AudioFixture = Encoding.UTF8.GetBytes("window = {\n name = \"audio_ui_window\"\n}\n");

    static void CheckInertGrants(string path, string session)
    {
        string text = File.ReadAllText(path);
        Check(text.Contains(Eu5Grants.Key(session, true, 0)) && text.Contains(Eu5Grants.Key(session, false, 100)) &&
            text.Contains(Eu5Grants.Key(session, true, 100)) && text.Contains("\n is_valid = { always = no }") &&
            text.Contains("effect = { }") && !text.Contains("add_morale") &&
            !text.Contains("add_food_percentage") && !text.Contains("change_province_food_percentage"),
            "expired names remain resolvable without a payable effect");
    }

    // Exercise a real child process and the shipping timeout, not the
    // current EU5 process. Simulate a reader preventing replacement at expiry.
    static void LockedExpiry(Eu5LinkFiles files, string window, string overlay, string grants)
    {
        var widget = new Eu5Widget(Tag);
        string ticket = Eu5Widget.Ticket();
        string recurring = Eu5Grants.Invoke(widget.Session, true, 100);
        files.PrepareGrants(widget.Session, Tag, 100);
        files.ArmRepeats(widget.Session);
        files.PrepareRepeatWindow(widget.Session, widget.RepeatBody(true, 100, ticket));
        files.Write(ticket, null, widget.Request(ticket, "A11", true, 100, Goods));
        using (var readLock = new FileStream(window, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var overlayLock = new FileStream(overlay, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Thread.Sleep(12500);
            Check(!files.RenewRepeats(), "a late host must not revive expired payments");
            Check(File.ReadAllText(overlay).Contains(recurring) && File.ReadAllText(window).Contains(ticket),
                "the test locks prevented removal and replacement");
            Check(SpinWait.SpinUntil(() => !File.ReadAllText(grants).Contains("add_morale"), 3500),
                "locked windows cannot prevent grant expiry");
            CheckInertGrants(grants, widget.Session);
        }
        Check(SpinWait.SpinUntil(() => !File.Exists(overlay) && !File.ReadAllText(window).Contains(ticket), 6500),
            "the guard retries both windows after transient locks");
        string inactive = File.ReadAllText(window);
        Check(!inactive.Contains("GetScriptedGui(") && !inactive.Contains("hs_request_"),
            "the expired widget cannot grant or replay");
        files.Restore();
        Check(!File.ReadAllText(window).Contains("ExecuteConsoleCommand") && !File.Exists(grants),
            "cleanup recognizes guard-owned changes");
    }

    static void WindowGuard(string game, Func<Eu5LinkFiles> prepare)
    {
        var target = Directory.CreateDirectory(Path.Combine(game, "in_game", "gui")).FullName;
        string path = Path.Combine(target, "audio_ui.gui");
        string source = Path.Combine(game, "main_menu", "gui", "audio_ui.gui");
        string ticket = Eu5Widget.Ticket();
        const BindingFlags flags = BindingFlags.Static | BindingFlags.NonPublic;
        var stamp = (Func<string, byte[]>)Delegate.CreateDelegate(typeof(Func<string, byte[]>),
            typeof(Eu5LinkFiles).GetMethod("Stamp", flags));
        var hash = (Func<byte[], string>)Delegate.CreateDelegate(typeof(Func<byte[], string>),
            typeof(Eu5LinkFiles).GetMethod("Hash", flags));
        byte[] original = Encoding.UTF8.GetBytes("foreign component");
        byte[] ours = stamp("# HEXSHIFT temporary window " + ticket + "\nsynthetic test\n");
        string digest = hash(ours);
        File.WriteAllBytes(source, original);
        using (var files = prepare())
        {
            Check(files.StartWindow(new Eu5Widget(Tag), ticket) == null && !File.Exists(path),
                "a different source build cannot open a window");
        }
        File.WriteAllBytes(path, original);
        using (var files = prepare())
        {
            Check(files.StartWindow(new Eu5Widget(Tag), ticket) == null &&
                File.ReadAllBytes(path).SequenceEqual(original), "unrelated overlay is never overwritten");
        }
        Reject(() => Eu5LinkFiles.RemoveWindow(source, ticket, digest), "reject a base game path");
        Reject(() => Eu5LinkFiles.RemoveWindow(path, ticket, hash(original)), "reject a file without a stamp");
        File.WriteAllBytes(path, ours);
        Reject(() => Eu5LinkFiles.RemoveWindow(path, Eu5Widget.Ticket(), digest), "ignore the wrong window owner");
        Check(File.Exists(path), "wrong owner did not delete a file");
        using (var files = prepare()) Check(!File.Exists(path), "recover an abandoned window on next attach");
        using (new Eu5WindowGuard(path, ticket, digest)) File.WriteAllBytes(path, ours);
        Check(!File.Exists(path), "close temporary window before returning to the UI");
        // EOF without parent cleanup is the same pipe state as an engine crash.
        using (var guard = new Eu5WindowGuard(path, ticket, digest))
        {
            File.WriteAllBytes(path, ours);
            var worker = (System.Diagnostics.Process)typeof(Eu5WindowGuard)
                .GetField("worker", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(guard);
            using (var locked = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                worker.StandardInput.Close();
                Check(!worker.WaitForExit(220), "guard waits for a locked window");
            }
            Check(worker.WaitForExit(2500) && worker.ExitCode == 0 && !File.Exists(path),
                "worker cleans the exact window after parent EOF and a transient lock");
        }
        Reject(() => {
            using (new Eu5WindowGuard(path, ticket, digest))
            {
                File.WriteAllBytes(path, ours);
                File.AppendAllText(path, "user edit");
            }
        }, "never delete a replacement on shutdown");
        Eu5LinkFiles.RecoverWindow(game);
        Check(File.ReadAllText(path).EndsWith("user edit") && File.ReadAllBytes(source).SequenceEqual(original),
            "modified and original files preserved after recovery");
        File.Delete(path);
        File.Delete(source);
    }

    static void GrantFiles(string game, Func<Eu5LinkFiles> prepare)
    {
        string directory = Path.Combine(game, "in_game", "common", "scripted_guis");
        string path = Path.Combine(directory, Eu5Grants.FileName);
        string session = Eu5Widget.Ticket();
        using (var files = prepare())
            Reject(() => files.PrepareGrants(session, Tag, 10), "do not create a missing game directory");
        Directory.CreateDirectory(directory);
        byte[] saved;
        using (var files = prepare())
        {
            Check(!File.Exists(path), "no grant file at startup");
            Check(files.PrepareGrants(session, Tag, 0), "first activation requires registration");
            Check(File.ReadAllText(path).EndsWith(Eu5Grants.Definitions(session, Tag, 0)), "first activation");
            files.PrepareGrants(session, Tag, 100);
            // Keep a lock that prevents rename and replacement on Windows.
            using (var hold = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                Check(!files.PrepareGrants(session, Tag, 100), "no re-registration at same percentage");
                Check(!files.PrepareGrants(session, Tag, 0), "morale reuses registered actions");
                Reject(() => files.PrepareGrants(session, Tag, 35), "locked edit");
            }
            foreach (int n in new[] { 25, 50, 5, 50 })
                files.PrepareGrants(session, Tag, n);
            string expected = Eu5Grants.Definitions(session, Tag, 50) + Eu5Grants.FoodEntries(session, Tag, 5);
            Check(File.ReadAllText(path).EndsWith(expected) &&
                !File.ReadAllText(path).Contains(Eu5Grants.Key(session, true, 25)), "only current and previous strength");
            Reject(() => files.PrepareGrants(Eu5Widget.Ticket(), Tag, 25), "second session cannot replace actions");
            saved = File.ReadAllBytes(path);
        }
        Check(!File.Exists(path), "remove grants on detach");
        File.WriteAllBytes(path, saved);
        using (var files = prepare()) Check(!File.Exists(path), "clean stale definitions from an interrupted session");
        File.WriteAllText(path, "unrelated script");
        using (var files = prepare())
            Reject(() => files.PrepareGrants(session, Tag, 100), "preserve unrelated file");
        Check(File.ReadAllText(path) == "unrelated script", "unrelated script survived");
        File.Delete(path);
        var changed = prepare();
        changed.PrepareGrants(session, Tag, 100);
        File.AppendAllText(path, "user changed");
        Reject(() => changed.Dispose(), "refuse to remove changed actions");
        Check(File.ReadAllText(path).EndsWith("user changed"), "changed actions retained");
        File.Delete(path);
    }

    static void RepeatWindows(string game, string run, string window, Func<Eu5LinkFiles> prepare)
    {
        string source = Path.Combine(game, "main_menu", "gui", "audio_ui.gui");
        string overlay = Path.Combine(game, "in_game", "gui", "audio_ui.gui");
        string grants = Path.Combine(game, "in_game", "common", "scripted_guis", Eu5Grants.FileName);
        var first = new Eu5Widget(Tag);
        var second = new Eu5Widget(Tag);
        string session = first.Session, other = second.Session;
        string body = first.RepeatBody(true, 100), food = first.RepeatBody(false, 100);
        string morale = second.RepeatBody(true, 0);
        File.WriteAllBytes(source, AudioFixture);
        using (var files = prepare())
        {
            files.PrepareGrants(session, Tag, 100);
            files.ArmRepeats(session);
            Reject(() => files.PrepareRepeatWindow(session, body), "unknown audio UI build");
            Check(!File.Exists(overlay), "an unsupported build creates no overlay");
        }
        var hash = (Func<byte[], string>)Delegate.CreateDelegate(typeof(Func<byte[], string>),
            typeof(Eu5LinkFiles).GetMethod("Hash", BindingFlags.NonPublic | BindingFlags.Static));
        var field = typeof(Eu5LinkFiles).GetField("repeatSourceHash", BindingFlags.NonPublic | BindingFlags.Instance);
        Func<Eu5LinkFiles> fixture = () => {
            var files = prepare();
            field.SetValue(files, hash(AudioFixture));
            return files;
        };
        File.WriteAllText(overlay, "foreign overlay");
        using (var files = fixture())
        {
            files.PrepareGrants(session, Tag, 100);
            files.ArmRepeats(session);
            Reject(() => files.PrepareRepeatWindow(session, body), "occupied overlay");
        }
        Check(File.ReadAllText(overlay) == "foreign overlay", "occupied overlay survives detach");
        File.Delete(overlay);
        byte[] saved, actions;
        using (var files = fixture())
        {
            Check(!File.Exists(overlay), "no repeat overlay on attach");
            files.PrepareGrants(session, Tag, 100);
            Reject(() => files.PrepareRepeatWindow(session, body), "an unguarded clock is not allowed");
            files.Disarm();
            Check(!File.Exists(grants), "cancel before guard startup retires the pending definitions");
            files.PrepareGrants(session, Tag, 100);
            files.ArmRepeats(session);
            Reject(() => files.PrepareRepeatWindow(other, morale), "different owner");
            Reject(() => files.PrepareRepeatWindow(session, body + morale), "mixed sessions");
            Reject(() => files.PrepareRepeatWindow(session, body + " widget = { ExecuteConsoleCommand }"),
                "the overlay may not dispatch commands");
            Check(!File.Exists(overlay), "invalid clocks have no side effects");
            files.PrepareRepeatWindow(session, body);
            saved = File.ReadAllBytes(overlay);
            actions = File.ReadAllBytes(grants);
            string mounted = File.ReadAllText(overlay);
            Check(mounted.Contains("audio_ui_window") && mounted.Contains(body) &&
                mounted.IndexOf(body, StringComparison.Ordinal) == mounted.LastIndexOf(body, StringComparison.Ordinal),
                "exactly one clock in the mounted copy");
            using (File.Open(overlay, FileMode.Open, FileAccess.Read, FileShare.None))
            using (File.Open(grants, FileMode.Open, FileAccess.Read, FileShare.None))
                Check(files.RenewRepeats(), "ordinary renewal does not read or rewrite the clock or actions");
            using (var hold = new FileStream(overlay, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                files.ArmRepeats(session);
                files.PrepareRepeatWindow(session, body);
                Reject(() => files.PrepareRepeatWindow(session, food), "a locked edit does not replace the clock");
            }
            Eu5LinkFiles.Expire(window, other);
            Check(File.ReadAllBytes(overlay).SequenceEqual(saved) && File.ReadAllBytes(grants).SequenceEqual(actions),
                "a delayed expiry cannot affect another owner");
            files.PrepareRepeatWindow(session, food);
            Check(File.ReadAllText(overlay).Contains(food) && !File.ReadAllText(overlay).Contains(body),
                "switching to food alone replaces the combined clock");
            files.Disarm();
            files.Disarm();
            Check(!File.Exists(overlay) && !File.Exists(grants), "turning off the last feature removes both files");
        }
        // Simulate power loss after publication, before either worker could clean up.
        File.WriteAllBytes(overlay, saved);
        File.WriteAllBytes(grants, actions);
        using (var files = fixture())
        {
            Check(!File.Exists(overlay) && !File.Exists(grants), "recover a stale pair when reconnecting");
            files.PrepareGrants(other, Tag, 25);
            files.PrepareGrants(other, Tag, 100);
            files.ArmRepeats(other);
            files.PrepareRepeatWindow(other, morale);
            Eu5LinkFiles.Expire(window, session);
            Check(File.ReadAllText(overlay).Contains(other) && File.ReadAllText(grants).Contains("add_morale"),
                "the previous session cannot disable the new one");
            Eu5LinkFiles.Expire(window, other);
            Eu5LinkFiles.Expire(window, other);
            Check(!File.Exists(overlay), "same-session expiry is idempotent");
            CheckInertGrants(grants, other);
            Check(File.ReadAllText(grants).Contains(Eu5Grants.Key(other, false, 25)) &&
                File.ReadAllText(grants).Contains(Eu5Grants.Key(other, true, 25)),
                "a cached older percentage is inert too");
            files.Restore();
            Check(!File.Exists(grants), "restore removes the worker's inert definitions");
            files.PrepareGrants(other, Tag, 0);
            files.ArmRepeats(other);
            files.PrepareRepeatWindow(other, morale);
        }
        Check(!File.Exists(overlay) && !File.Exists(grants), "normal exit while armed cleans both files");
        var edited = fixture();
        edited.PrepareGrants(session, Tag, 100);
        edited.ArmRepeats(session);
        edited.PrepareRepeatWindow(session, body);
        File.AppendAllText(overlay, "manual edit");
        Reject(() => edited.PrepareRepeatWindow(session, food), "do not replace a changed overlay");
        Eu5LinkFiles.Expire(window, session);
        Check(File.ReadAllText(overlay).EndsWith("manual edit"), "expiry preserves a user edit");
        CheckInertGrants(grants, session);
        Reject(() => edited.Dispose(), "do not remove a changed overlay");
        using (var files = fixture())
            Check(File.ReadAllText(overlay).EndsWith("manual edit") && !File.Exists(grants),
                "an external edit survives recovery without blocking independent cleanup");
        File.Delete(overlay);
        using (var files = fixture()) ResumeGrants(files, run, window, overlay, grants);
        using (var files = fixture()) LockedExpiry(files, window, overlay, grants);
        Check(File.ReadAllBytes(source).SequenceEqual(AudioFixture) && !File.Exists(overlay) && !File.Exists(grants),
            "original UI unchanged and no repeat files left behind");
        File.Delete(source);
    }

    static void Files()
    {
        int pid = System.Diagnostics.Process.GetCurrentProcess().Id;
        string temp = Path.GetFullPath(Path.GetTempPath());
        string leaf = "hexshift-eu5-" + Guid.NewGuid().ToString("N");
        string root = Path.Combine(temp, leaf);
        Eu5LinkFiles.CheckPath(root);
        Check(!Directory.Exists(root), "private test directory");
        string game = Path.Combine(root, "game"), doc = Path.Combine(root, "documents");
        string gui = Path.Combine(game, "main_menu", "gui");
        string folder = Path.Combine(gui, "scripted_widgets");
        string window = Path.Combine(gui, Eu5LinkFiles.Name + ".gui");
        string registry = Path.Combine(folder, Eu5LinkFiles.Name + ".txt");
        string run = Path.Combine(doc, "run");
        string ticket = Eu5Widget.Ticket();
        string command = Path.Combine(run, Eu5LinkFiles.RunFile(ticket));
        string source = Path.Combine(gui, "existing.gui");
        string playset = Path.Combine(doc, "playsets.json");
        Func<Eu5LinkFiles> prepare = () => new Eu5LinkFiles(pid, game, doc, Goods);
        try
        {
            Directory.CreateDirectory(folder);
            Directory.CreateDirectory(doc);
            Reject(() => Eu5LinkFiles.CheckRepeatPath(Path.Combine(root, "other", "main_menu", "gui",
                Eu5LinkFiles.Name + ".gui")), "the expected file name is insufficient outside a game root");
            ReplyLog(doc);
            LocationLog(doc).GetAwaiter().GetResult();
            using (var files = prepare()) ExchangeLog(files, run);
            WindowGuard(game, prepare);
            GrantFiles(game, prepare);
            RepeatWindows(game, run, window, prepare);
            using (var files = prepare()) SiteLossPoll(files);
            using (var files = prepare()) RepeatFiles(files, window);
            File.WriteAllText(playset, "playset");
            File.WriteAllText(source, "user");
            byte[] savedGui, savedReg, savedCommand;
            using (var files = prepare())
            {
                Check(File.Exists(window) && File.Exists(registry), "prepare only a widget");
                Check(!File.ReadAllText(window).Contains("ExecuteConsoleCommand"), "inert until handshake");
                Reject(() => { using (var conflict = prepare()) { } }, "one owner");
                files.Write(ticket, "request", "widget");
                savedCommand = File.ReadAllBytes(command);
                savedGui = File.ReadAllBytes(window);
                savedReg = File.ReadAllBytes(registry);
                files.Complete(ticket);
                Check(!File.Exists(command), "complete command removed");
                string session = Eu5Widget.Ticket();
                files.ArmRetirement(Tag, session);
                files.ArmRetirement(Tag, session);
                string cleanup = Path.Combine(run, Eu5LinkFiles.RunFile(session));
                Check(File.ReadAllText(cleanup).Contains("c:KOR"), "session guard is available");
                Reject(() => File.AppendAllText(cleanup, "external change"), "session guard is read-only");
                Reject(() => files.ArmRetirement(Tag, Eu5Widget.Ticket()), "cannot replace an armed guard");
                files.Restore();
            }
            Check(!File.Exists(window) && !File.Exists(registry) && !Directory.Exists(run), "no leftovers");
            Directory.CreateDirectory(run);
            string user = Path.Combine(run, Eu5LinkFiles.RunFile(Eu5Widget.Ticket()));
            File.WriteAllText(user, "unrelated");
            File.WriteAllBytes(window, savedGui);
            File.WriteAllBytes(registry, savedReg);
            File.WriteAllBytes(command, savedCommand);
            using (var files = prepare())
            {
                Check(!File.Exists(command) && !File.ReadAllText(window).Contains("request"), "recover interrupted request");
                Check(File.ReadAllText(user) == "unrelated", "foreign command preserved");
            }
            File.WriteAllText(window, "user");
            Reject(() => { using (var conflict = prepare()) { } }, "do not replace existing data");
            Check(File.ReadAllText(window) == "user", "original GUI intact");
            File.Delete(window);
            var interrupted = prepare();
            interrupted.Write(ticket, "request", "widget");
            File.AppendAllText(window, "manual edit");
            Reject(() => interrupted.Restore(), "do not change edited widget");
            Reject(() => interrupted.Dispose(), "preserve external edit during cleanup");
            Check(File.ReadAllText(window).EndsWith("manual edit") && !File.Exists(registry) &&
                !File.Exists(command), "independent cleanup");
            Check(File.ReadAllText(user) == "unrelated" && File.ReadAllText(playset) == "playset" &&
                File.ReadAllText(source) == "user", "game and profile originals unchanged");
            Reject(() => Eu5LinkFiles.CheckPath("relative"), "relative path");
            Reject(() => Eu5LinkFiles.CheckPath(@"\\server\foo"), "nonlocal path");
        }
        finally
        {
            Eu5LinkFiles.CheckPath(root);
            if (Path.GetFullPath(root) == Path.Combine(temp, leaf) && Directory.Exists(root))
                Directory.Delete(root, true);
        }
    }

    public static void Main(string[] args)
    {
        if (args.Length == 1 && args[0] == Eu5WindowGuard.Mode)
        {
            Environment.ExitCode = Eu5WindowGuard.WaitForCleanup();
            return;
        }
        if (args.Length == 1 && args[0] == Eu5RepeatGuard.Mode)
        {
            Environment.ExitCode = Eu5RepeatGuard.WaitForExpiry();
            return;
        }
        Eu5ClockTest.Run();
        PlayerActions(args[0]);
        Modifiers();
        Handshakes().GetAwaiter().GetResult();
        Commands();
        GrantDefinitions();
        Repeats();
        MapSelection();
        LocalControlCap();
        SiteWatch();
        CleanupReceipts();
        Receipts();
        Files();
        Console.WriteLine("EU5 temporary link: {0} checks passed", checks);
    }
}
