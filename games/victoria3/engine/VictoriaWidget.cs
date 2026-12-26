using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace HEXSHIFT.Engine.Victoria3
{
    // A tiny non-interactive scripted widget. Each generated request has a
    // fresh marker, and a write is executable only in the session that opened it.
    // Game-side guards are re-evaluated even when the desktop is minimized.
    sealed class VictoriaWidget
    {
        const string Header = "widget = {\n name = \"hexshift_v3\"\n size = { 1 1 }\n" +
            " alwaystransparent = yes\n visible = \"[InDebugMode]\"\n";
        internal const string Idle = Header + " state = { name = _show " +
            "on_start = \"[GetVariableSystem.Clear('hs_v3_session')]\" }\n}\n";
        const string Scope = "GuiScope.SetRoot(GetPlayer.MakeScope)";
        const string Protected = "GetScriptedGui('hexshift_v3_protected').IsShown(" + Scope + ".End)";
        const string Ready = "GetScriptedGui('hexshift_v3_ready_player').IsShown(" + Scope + ".End)";
        const string Release = "GetScriptedGui('hexshift_v3_release').Execute(GuiScope.End)";
        const string Today = "GetVariableSystem.Set('hs_v3_day',GetCurrentGameDate.GetString)";
        static readonly string World = All("InDebugMode", "IsInGame", "Not(IsPreparationLobby)",
            "Not(GameIsMultiplayer)", "Not(GameHasMultiplePlayers)", "Not(IsIronmanEnabled)",
            "Not(CanGetAchievements)");
        static readonly string Solo = All(World, "Not(IsObserver)", "GetMetaPlayer.HasPlayable", "GetPlayer.IsValid", Ready);

        readonly string[] regions;
        internal bool HasRegions { get { return regions.Length > 0; } }
        internal VictoriaWidget(string[] landRegions)
        {
            regions = landRegions;
        }
        internal readonly string Session = Nonce();
        internal string Lost { get { return Session + "lost"; } }
        internal int CountryId;

        internal static string Nonce()
        {
            return "hs" + Guid.NewGuid().ToString("N");
        }

        static string Fold(string fn, params string[] fields)
        {
            string result = fields[fields.Length - 1];
            for (int i = fields.Length - 2; i >= 0; --i)
                result = fn + "(" + fields[i] + "," + result + ")";
            return result;
        }

        static string All(params string[] conditions)
        {
            return Fold("And", conditions);
        }

        static string Has(string name, string value)
        {
            return "GetVariableSystem.HasValue('hs_v3_" + name + "','" + value + "')";
        }

        static string Set(string name, string value)
        {
            return "GetVariableSystem.Set('hs_v3_" + name + "','" + value + "')";
        }

        static readonly string SameWorld = All(World,
            "GetVariableSystem.HasValue('hs_v3_seed',GetGlobalRandomSeedString)");

        string SameGame
        {
            get
            {
                return All(SameWorld, "Not(IsObserver)", "GetMetaPlayer.HasPlayable", "GetPlayer.IsValid", Ready,
                    "EqualTo_int32(GetPlayer.GetID,'(int32)" + CountryId.ToString(CultureInfo.InvariantCulture) + "')");
            }
        }

        static string Effect(string name, decimal? target = null)
        {
            string scope = Scope;
            if (target.HasValue)
            {
                if (target < 0 || target > 1000000000m || Decimal.Truncate(target.Value) != target.Value)
                    throw new ArgumentOutOfRangeException("target");
                scope += ".AddScope('hs_target',MakeScopeValue('(CFixedPoint)" +
                    target.Value.ToString("0", CultureInfo.InvariantCulture) + "'))";
            }
            return "GetScriptedGui('hexshift_v3_" + name + "').Execute(" + scope + ".End)";
        }

        void AddDaily(List<string> effects, string id)
        {
            if (id == "V3_interests")
            {
                if (!HasRegions) throw new InvalidOperationException("전략 지역 정보를 찾을 수 없습니다.");
                foreach (string region in regions)
                {
                    string zone = "GetStrategicRegion('" + region + "')";
                    string delta = "Subtract_CFixedPoint(GetPlayer.GetTargetInvolvementIn(" + zone +
                        ".Self),GetPlayer.GetCurrentInvolvementIn(" + zone + ".Self))";
                    effects.Add("GetScriptedGui('hexshift_v3_interests').Execute(" + Scope +
                        ".AddScope('hs_delta',MakeScopeValue(" + delta + ")).AddScope('hs_zone'," + zone + ".MakeScope).End)");
                }
            }
            else if (VictoriaActions.Daily(id))
                effects.Add(Effect(id == "V3_health" ? "protect" : id.Substring(3)));
        }

        static string ReadState(string marker)
        {
            var fields = new List<string> { "'version " + marker + "_'", "ToString_int32(GetPlayer.GetID)",
                "'_'", "GetPlayer.GetTagName" };
            foreach (string n in new[] { "GoldReserves", "InvestmentPool", "GoldReserveLimit", "Infamy" })
            {
                fields.Add("'_'");
                fields.Add("ToString_int32(FixedPointToInt(GetPlayer.Get" + n + "))");
            }
            fields.Add("'_'");
            fields.Add("ToString_int32(GetPlayer.GetNumSupplyShips)");
            fields.Add("'_'");
            fields.Add("Select_CString(" + Protected + ",'1','0')");
            foreach (string id in VictoriaActions.Speeds)
                fields.Add("Select_CString(GetScriptedGui('hexshift_v3_stop_" + id.Substring(3) +
                    "').IsShown(" + Scope + ".End),'1','0')");
            return "ExecuteConsoleCommand(" + Fold("Concatenate", fields.ToArray()) + ")";
        }

        static void State(StringBuilder gui, string key, string when, params string[] effects)
        {
            gui.Append(" widget = {\n  name = \"").Append(key).Append("\"\n  size = { 1 1 }\n")
                .Append("  alwaystransparent = yes\n  state = {\n   name = \"").Append(key)
                .Append("\"\n   trigger_when = \"[").Append(when).Append("]\"\n");
            foreach (string effect in effects)
                gui.Append("   on_start = \"[").Append(effect).Append("]\"\n");
            gui.Append("   duration = 0.1\n  }\n }\n");
        }

        static string Version(string marker)
        {
            return "ExecuteConsoleCommand('version " + marker + "')";
        }

        internal string Open()
        {
            var gui = new StringBuilder(Header);
            string fresh = "Not(" + Has("seen", Session) + ")";
            // A save made while a timed bonus was enabled can still contain it.
            State(gui, Session, All(Solo, fresh), Set("seen", Session), Set("session", Session),
                "GetVariableSystem.Set('hs_v3_seed',GetGlobalRandomSeedString)", Release, ReadState(Session));
            State(gui, Session + "blocked", All("InDebugMode", "IsInGame", fresh,
                "Or(GameIsMultiplayer,Or(GameHasMultiplePlayers,Or(IsIronmanEnabled,CanGetAchievements)))"),
                Set("seen", Session), Version(Session + "_blocked"));
            return gui.Append("}\n").ToString();
        }

        internal string Request(string marker, ISet<string> active, string id = null, decimal value = 0)
        {
            var gui = new StringBuilder(Header);
            string valid = All(Has("session", Session), SameGame);
            var effects = new List<string> { Set("seen", marker) };
            if (id == null) effects.Add(ReadState(marker));
            else
            {
                if (!VictoriaActions.Known(id)) throw new ArgumentException("지원하지 않는 기능입니다.");
                string command = VictoriaActions.Command(id);
                if (command != null)
                    effects.Add("ExecuteConsoleCommands('" + command + ";version " + marker + "')");
                else
                {
                    switch (id)
                    {
                        case "V3_gold": effects.Add(Effect("gold", value)); break;
                        case "V3_investment": effects.Add(Effect("investment", value)); break;
                        case "V3_infamy": effects.Add(Effect("reset_infamy")); break;
                        default:
                            if (active.Contains(id)) AddDaily(effects, id);
                            else if (id == "V3_health") effects.Add(Effect("protected"));
                            else if (Array.IndexOf(VictoriaActions.Speeds, id) >= 0)
                                effects.Add(Effect("stop_" + id.Substring(3)));
                            break;
                    }
                    effects.Add(Version(marker));
                }
            }
            // The explicit activation already runs once, including while paused.
            // Never send its involvement delta a second time on that same day.
            var daily = new List<string>();
            foreach (string other in active)
                if (other != id) AddDaily(daily, other);
            if (daily.Count == 0 && VictoriaActions.Daily(id) && active.Contains(id))
                effects.Insert(1, Today);
            State(gui, marker, All(valid, "Not(" + Has("seen", marker) + ")"), effects.ToArray());
            if (daily.Count > 0)
            {
                daily.Insert(0, Today);
                State(gui, "hs_daily", All(valid, "Not(GetVariableSystem.HasValue('hs_v3_day',GetCurrentGameDate.GetString))"),
                    daily.ToArray());
            }
            OnChange(gui, active, id, marker);
            return gui.Append("}\n").ToString();
        }

        static string RestoreSwitches(ISet<string> active, string marker)
        {
            var commands = new List<string>();
            foreach (var pair in VictoriaActions.Switches)
                if (active.Contains(pair.Key)) commands.Add(pair.Value);
            commands.Add("version " + marker);
            return "'" + String.Join(";", commands) + "'";
        }

        // A tag switch inside this single-player campaign must not leave global
        // switches on. Never target the new country's units or finances. The
        // guard also covers switching before a just-published request has run.
        void OnChange(StringBuilder gui, ISet<string> active, string id = null, string marker = null)
        {
            string after = RestoreSwitches(active, Lost);
            string signal = "'version " + Lost + "'";
            if (id != null && VictoriaActions.Switches.ContainsKey(id))
            {
                var before = new HashSet<string>(active);
                if (!before.Remove(id)) before.Add(id);
                after = "Select_CString(" + Has("seen", marker) + "," + after + "," +
                    RestoreSwitches(before, Lost) + ")";
            }
            const string end = "GetVariableSystem.Clear('hs_v3_session')";
            string lost = All("InDebugMode", Has("session", Session), "Not(" + SameGame + ")");
            State(gui, "hs_lost", All(lost, SameWorld), end, Release,
                after == signal ? Version(Lost) : "ExecuteConsoleCommandsForced(" + after + ")");
            State(gui, "hs_changed", All(lost, "Not(" + SameWorld + ")"), end, Version(Lost));
        }

        internal string Close(string marker, ISet<string> active)
        {
            var gui = new StringBuilder(Header);
            var effects = new List<string> { "GetVariableSystem.Clear('hs_v3_session')", Release };
            effects.Add("ExecuteConsoleCommandsForced(" + RestoreSwitches(active, marker) + ")");
            State(gui, marker, All(Has("session", Session), SameGame), effects.ToArray());
            OnChange(gui, active);
            return gui.Append("}\n").ToString();
        }
    }
}
