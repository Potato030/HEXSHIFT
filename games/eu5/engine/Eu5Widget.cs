using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace HEXSHIFT.Engine.Eu5
{
    // EU5 handles the commands inside its own debug UI. No keyboard input,
    // foreground-window switching, clipboard access or visible overlay.
    internal sealed class Eu5Widget
    {
        const string Date = "GetDateString";
        const string Hour = "GetDateStringWithHour";
        readonly string session = Ticket();
        readonly string gate, tag, singlePlayer;
        internal string Session { get { return session; } }
        // A debug window may outlive its file. An old window must never
        // re-arm merely because a different connection used a new ticket.
        string SentKey { get { return "sent_" + session; } }
        string ClockKey { get { return "clock_" + session; } }
        internal string ClockTicket { get; set; }
        internal Eu5Location ActiveSite { get; set; }
        internal Eu5Widget(string country)
        {
            Eu5Effects.Country(country);
            tag = country;
            singlePlayer = All("InDebugMode", "GetPlayer.IsValid", "GetPlayer.IsPlayer",
                "Not(GameIsMultiplayer)", "Not(GameHasMultiplePlayers)", "Not(GameIsIronman)",
                "Not(CanGetAchievements)");
            gate = All(singlePlayer, "EqualTo_string(GetPlayer.GetTag,'" + tag + "')");
        }

        internal static string Ticket() { return Guid.NewGuid().ToString("N"); }
        internal static void CheckTicket(string ticket)
        {
            if (!Regex.IsMatch(ticket ?? "", @"\A[a-f0-9]{32}\z")) throw new ArgumentException("ticket");
        }

        internal static string Window(string body)
        {
            return "window = {\n name = \"" + Eu5LinkFiles.Name + "\"\n layer = topbar\n size = { 1 1 }\n" +
                " datacontext = \"[GetPlayer]\"\n alwaystransparent = yes\n visible = \"[GetPlayer.IsValid]\"\n" + body + "}\n";
        }

        static string All(params string[] parts)
        {
            string expression = parts[parts.Length - 1];
            for (int i = parts.Length - 2; i >= 0; --i) expression = "And(" + parts[i] + "," + expression + ")";
            return expression;
        }

        // A single child of the temporary, already-loaded window. It can
        // only ask the debug UI to create our inert window. No game action,
        // path or console string is accepted from a caller.
        internal string StartWindow(string attemptedTicket)
        {
            CheckTicket(attemptedTicket);
            string stamp = "'" + attemptedTicket + "'";
            string created = "created_" + attemptedTicket;
            var child = new StringBuilder();
            State(child, "start_" + attemptedTicket, All(gate,
                "Not(" + Has("issued_" + attemptedTicket, "'1'") + ")", "Not(" + Has(created, stamp) + ")"),
                new[] { Set(created, stamp), "ExecuteConsoleCommand('gui.createwidget gui/" +
                    Eu5LinkFiles.Name + ".gui " + Eu5LinkFiles.Name + "')" });
            return child.ToString();
        }

        static string Has(string key, string value)
        {
            return "GetVariableSystem.HasValue('hs_eu5_" + key + "'," + value + ")";
        }

        static string Set(string key, string value)
        {
            return "GetVariableSystem.Set('hs_eu5_" + key + "'," + value + ")";
        }

        static void State(StringBuilder b, string name, string condition, IEnumerable<string> actions)
        {
            b.Append(" widget = {\n  name = \"hs_").Append(name)
                .Append("\"\n  size = { 1 1 }\n  alwaystransparent = yes\n  state = {\n   name = \"hs_")
                .Append(name).Append("\"\n   trigger_when = \"[").Append(condition).Append("]\"\n");
            foreach (string action in actions) b.Append("   on_start = \"[").Append(action).Append("]\"\n");
            b.Append("   duration = 0.1\n  }\n }\n");
        }

        string SameSession
        {
            get { return All(gate, Has("session", "'" + session + "'"), Has("player", "ToString_int32(GetPlayer.GetID)")); }
        }

        internal static bool ChangesClock(string operation)
        {
            return operation == "A10" || operation == "A11" || operation == "configure" ||
                operation == "stopped" || operation == "control_cap";
        }

        // A dynamically created request window is not guaranteed to stay on
        // screen. Keep the game-clock states on a mounted window, with a new
        // token on each change. No console commands or periodic host writes.
        internal string RepeatBody(bool morale, decimal food, string ticket = null, Eu5Location site = null)
        {
            ticket = ticket ?? ClockTicket ?? session;
            CheckTicket(ticket);
            if (!morale && food == 0) throw new ArgumentException("repeat");
            var b = new StringBuilder();
            string id = "'" + ticket + "'";
            string mounted = "mounted_" + ticket;
            State(b, "mounted", All(SameSession, "Not(" + Has(mounted, "'1'") + ")",
                Eu5Grants.Ready(session, morale, food)), new[] { Set(mounted, "'1'") });
            // Even if the request window disappears, switching country or
            // player cannot reactivate the old clock on returning.
            State(b, "suspend", All(singlePlayer, Has("session", "'" + session + "'"),
                Has(ClockKey, id), "Not(" + SameSession + ")"),
                new[] { Set(ClockKey, "'off'") });
            string active = All(SameSession, Has(ClockKey, id), "Not(IsGamePaused)",
                "Not(" + Has("request_hour", Hour) + ")", "Not(" + Has("retired", "'" + session + "'") + ")");
            // A lost site's cleanup takes priority over an hourly grant.
            // Defer it by one frame without consuming either game clock.
            if (site != null)
                active = All(active, "Or(" + Owned(site) + "," + Has("lost", id) + ")");
            if (food > 0)
            {
                var daily = new List<string> { Set("food_date", Date) };
                if (morale) daily.Add(Set("morale_hour", Hour));
                daily.Add(Eu5Grants.Invoke(session, morale, food));
                string today = Has("food_date", Date);
                State(b, "food", All(active, "Not(" + today + ")", Eu5Grants.Ready(session, morale, food)), daily);
                active = All(active, today);
            }
            if (morale)
                State(b, "morale", All(active, "Not(" + Has("morale_hour", Hour) + ")", Eu5Grants.Ready(session, true, 0)),
                    new[] { Set("morale_hour", Hour), Eu5Grants.Invoke(session, true, 0) });
            return b.ToString();
        }

        static string Selected(string key)
        {
            if (!Eu5Effects.ValidGood(key)) throw new ArgumentException("재화를 확인하세요.");
            return "EqualTo_string(GoodsDetailsModeGetView.GetGoods.GetKey,'" + key + "')";
        }

        static string Owned(Eu5Location site)
        {
            string place = "GetLocationByKey('" + site.Tag + "')";
            return All(place + ".GetOwner.IsPlayer", place + ".GetController.IsPlayer");
        }

        void AppendRetirement(StringBuilder b, Eu5Location pending = null, bool cleanup = true, string repeat = null)
        {
            // Run on the game's next frame, before the host tears down an
            // invalid connection. This is a cleanup-only operation.
            string stamp = "'" + session + "'";
            var retire = new List<string> { Set("retired", stamp) };
            if (cleanup) retire.Add("ExecuteConsoleCommand('run " + Eu5LinkFiles.RunFile(session) + "')");
            State(b, "retire_" + session, All(singlePlayer, Has("session", stamp),
                "Not(EqualTo_string(GetPlayer.GetTag,'" + tag + "'))", "Not(" + Has("retired", stamp) + ")"), retire);
            if (repeat != null)
                State(b, "player_changed_" + session, All(singlePlayer, Has("session", stamp),
                    "EqualTo_string(GetPlayer.GetTag,'" + tag + "')",
                    "Not(" + Has("player", "ToString_int32(GetPlayer.GetID)") + ")",
                    "Not(" + Has("retired", stamp) + ")"), new[] { Set("retired", stamp) });
            if (!cleanup) return;
            // Repeating supplies or morale can keep the request widget alive
            // after the first ON. Arm the watcher in that same request.
            Eu5Location site = ActiveSite ?? pending;
            if (site != null)
            {
                var lost = new List<string>();
                string condition = All(SameSession, "Not(" + Owned(site) + ")");
                if (repeat != null)
                {
                    condition = All(condition, "Not(" + Has("lost", repeat) + ")");
                    lost.Add(Set("lost", repeat));
                }
                lost.Add("ExecuteConsoleCommand('run " + Eu5LinkFiles.RunFile(session) + "')");
                State(b, "lost_" + session, condition, lost);
            }
        }

        // A timeout may discard all request and repeat states, but must
        // leave the country and selected-site cleanup states in place.
        internal static string RepeatEnd(string session)
        {
            CheckTicket(session);
            return "# HEXSHIFT end repeat " + session + "\n";
        }

        internal string Idle()
        {
            var b = new StringBuilder();
            AppendRetirement(b);
            return Window(b.ToString());
        }

        internal string Request(string ticket, string operation, bool morale, decimal food, string[] goods, string selected = null,
            bool watchCountry = false, Eu5Location location = null, bool resumeClock = false)
        {
            CheckTicket(ticket);
            if (resumeClock && operation != "configure") throw new ArgumentException("resumeClock");
            bool hello = operation == "hello", pick = operation == "pick";
            bool paused = Eu5Effects.IsStat(operation) || Eu5OneShot.ById.ContainsKey(operation) ||
                pick || operation == "pick_location" || operation == "B8" || operation == "B6" || operation == "court_999";
            if (location != null && operation != "raise_control" && operation != "control_cap")
                throw new ArgumentException("지점 적용 대상을 확인하세요.");
            if (!Eu5Effects.Supports(operation) && !new[] { "hello", "release", "stopped", "configure", "pick", "pick_location" }.Contains(operation))
                throw new ArgumentException("지원하지 않는 연동 동작입니다.");
            var b = new StringBuilder();
            string id = "'" + ticket + "'";
            // A still-loaded older layout must not replay on a later command.
            string once = "issued_" + ticket;
            string condition = All(hello ? gate : SameSession, "Not(" + Has(SentKey, id) + ")",
                "Not(" + Has(once, "'1'") + ")");
            bool repeating = morale || food > 0;
            bool mount = repeating && ChangesClock(operation);
            if (mount)
                condition = All(condition, Has("mounted_" + ticket, "'1'"), Eu5Grants.Ready(session, morale, food));
            var actions = new List<string> { Set(once, "'1'"), Set(SentKey, id) };
            if (mount) actions.Add(Set(ClockKey, id));
            else if (!repeating && (hello || operation == "release" || operation == "stopped"))
                actions.Add(Set(ClockKey, "'off'"));
            // Keep a user command and an automatic command out of the same
            // frame. Leave the food date intact when editing its percentage.
            if (repeating) actions.Add(Set("request_hour", Hour));
            if (hello)
            {
                actions.Add(Set("session", "'" + session + "'"));
                actions.Add(Set("player", "ToString_int32(GetPlayer.GetID)"));
            }
            // User actions must succeed through the corresponding .txt request.
            Action<string, string> signal = (why, test) => State(b, why, test, new List<string>(actions) {
                "ExecuteConsoleCommand('effect error_log = HX5_" + ticket + "_" + why + "')" });
            if (paused)
            {
                signal("pause", All(condition, "Not(IsGamePaused)"));
                condition = All(condition, "IsGamePaused");
            }
            if (operation == "pick_location" || location != null)
            {
                const string open = "IsLateralViewOpened('location')";
                signal("select_location", All(condition, "Not(" + open + ")"));
                condition = All(condition, open);
                if (location != null)
                {
                    // The second request must still be for the exact same open panel.
                    string same = All("IsLateralViewOpenedWithParams('location','location = " + location.Id + "')",
                        "EqualTo_string(ToString_int32(GetLocationByKey('" + location.Tag + "').GetId),'" + location.Id + "')");
                    signal("location_changed", All(condition, "Not(" + same + ")"));
                    condition = All(condition, same);
                }
            }
            if (pick || operation == "B8")
            {
                string open = "IsLateralViewOpened('goods_details')";
                if (!pick)
                {
                    if (!goods.Contains(selected)) throw new ArgumentException("게임에서 재화를 다시 선택하세요.");
                    open = All(open, Selected(selected));
                }
                signal("select", All(condition, "Not(" + open + ")"));
                condition = All(condition, open);
                if (pick)
                {
                    foreach (string key in goods) signal("pick_" + key, All(condition, Selected(key)));
                }
            }
            if (!pick)
            {
                if (operation == "A10" || (resumeClock && morale)) actions.Add(Set("morale_hour", Hour));
                if (operation == "A11" || (resumeClock && food > 0)) actions.Add(Set("food_date", Date));
                actions.Add("ExecuteConsoleCommand('run " + Eu5LinkFiles.RunFile(ticket) + "')");
                State(b, "request_" + ticket, condition, actions);
            }
            var pending = operation == "control_cap" ? location : null;
            if (repeating) b.Append(RepeatEnd(session));
            if (watchCountry || repeating)
                AppendRetirement(b, pending, watchCountry, repeating ?
                    (mount || ClockTicket == null ? id : "'" + ClockTicket + "'") : null);
            return Window(b.ToString());
        }
    }
}
