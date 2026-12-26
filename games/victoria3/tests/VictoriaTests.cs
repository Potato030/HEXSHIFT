using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using HEXSHIFT.Engine;
using HEXSHIFT.Engine.Victoria3;

// This fixture uses only a temporary folder and this test process. No game,
// installed profile, user saves, Steam, credentials or interactive input.
static class VictoriaTests
{
    static int checks;

    static void Require(bool ok, string label)
    {
        ++checks;
        if (!ok) throw new Exception(label);
    }

    static void Reject<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { ++checks; return; }
        throw new Exception("Expected rejection: " + label);
    }

    static Dictionary<string, Feature> Load(string root)
    {
        return new JavaScriptSerializer().Deserialize<List<Feature>>(
            File.ReadAllText(Path.Combine(root, "resources", "features.json")))
            .Where(f => f.game == "victoria3").ToDictionary(f => f.id);
    }

    static void TestPlans(Dictionary<string, Feature> rows)
    {
        var w = new VictoriaWidget { CountryId = 7 };
        var on = new HashSet<string>();
        Require(rows.Count == 28 && VictoriaActions.Switches.Count == 19, "full action catalog");
        Require(rows.Values.All(f => String.IsNullOrEmpty(f.warning) ==
            (!VictoriaActions.Switches.ContainsKey(f.id) || f.id == "V3_yesmen")), "incorrect AI scope");
        Require(!VictoriaActions.Known("V3_supply;money 500"), "unknown id");
        foreach (var f in rows.Values)
        {
            Require(VictoriaActions.Known(f.id), "unknown " + f.id);
            Require(VictoriaActions.Explanation(f.id).Length > 0, "missing hint");
            string key = VictoriaWidget.Nonce();
            on.Add(f.id);
            string gui = w.Request(key, on, f.id, 123);
            Require(gui.Contains("version " + key), "no acknowledgement");
            foreach (var guard in new[] { "Not(GameIsMultiplayer)", "Not(GameHasMultiplePlayers)",
                "Not(IsIronmanEnabled)", "Not(CanGetAchievements)", "GetPlayer.IsValid", "Not(IsObserver)",
                "IsInGame", "hexshift_v3_ready", "GetGlobalRandomSeedString", "GetPlayer.GetID,'(int32)7'",
                "hs_v3_session','" + w.Session, "Not(GetVariableSystem.HasValue('hs_v3_seen','" + key })
                Require(gui.Contains(guard), "unguarded request: " + guard);
            if (VictoriaActions.Amount(f.id)) Require(gui.Contains("(CFixedPoint)123"), "numeric target");
            if (VictoriaActions.Command(f.id) != null)
                Require(gui.Contains("'" + VictoriaActions.Command(f.id) + ";version " + key), "native action mapped");
        }
        string close = w.Close("hsEnd", on);
        string guarded = w.Request("hsRead", on);
        Require(guarded.Contains("hexshift_v3_research').Execute") && !guarded.Contains("fastresearch"),
            "only the selected country's project should be affected");
        Require(guarded.Contains("ExecuteConsoleCommandsForced(Select_CString(") &&
            guarded.Contains("hs_v3_seed") && guarded.Contains("fastbuild;") &&
            guarded.Contains("'version " + w.Lost + "'"), "restore in the same campaign on country change");
        Require(!w.Request("hsRead", new HashSet<string>()).Contains("fastbuild"), "empty flags on release");
        Require(w.Request("hsToggle", new HashSet<string>(), "V3_build").Contains(
            "Select_CString(GetVariableSystem.HasValue('hs_v3_seen','hsToggle')"), "unprocessed toggle guard");
        foreach (var value in VictoriaActions.Switches.Values)
            Require(close.Contains(value + ";"), "cleanup " + value);
        Require(!close.Contains("add_supply_ships") && !close.Contains("research 5") &&
            !close.Contains("reset_infamy") && !close.Contains("hs_target"), "cleanup must never replay one-shots");
        Require(close.Contains("hexshift_v3_protected") && close.Contains("Clear('hs_v3_session')"), "release");
        var empty = new HashSet<string>();
        Require(!w.Request("read", empty).Contains("hs_daily"), "no daily work when disabled");
        Require(w.Request("read", on).Contains("GetCurrentGameDate.GetString"), "daily recurrence");
        Require(w.Open().Contains("_blocked") && !w.Open().Contains("ExecuteConsoleCommands("), "non-writing open");
        Require(!VictoriaWidget.Idle.Contains("ExecuteConsole"), "idle");
        Reject<ArgumentException>(() => w.Request("x", on, "bad;tag AAA"), "arbitrary commands");
        foreach (decimal v in new[] { -1m, 0.5m, 1000000001m })
            Reject<ArgumentOutOfRangeException>(() => w.Request("x", on, "V3_gold", v), "invalid amount");
        foreach (string invalid in new[] { "", "_1_XX", "_1_AB;C_2_3_4_0_5_1", "_1_GBR_2_3_0_0_5_0",
            "_1_GBR_2_3_4_0_-1_0", "_1_GBR_2_3_4_0_5_2", "_1_GBR_2_3_4_0_5_1_extra" })
            Reject<InvalidOperationException>(() => VictoriaState.Parse(invalid), "malformed response");
    }

    static void TestProfile(string root, string temp)
    {
        string local = Path.Combine(temp, "HEXSHIFT TEST");
        using (var module = new VictoriaModule())
        {
            module.Initialize(new GameSpec { kind = "trainer", assistedLaunch = true }, Load(root),
                root, Path.Combine(local, "data"), (a,b,c) => { }, s => { }, () => { });
            string saves = Path.Combine(local, "profiles", "victoria3", "save games");
            Require(module.PrepareSaveFolder() == saves && Directory.Exists(saves), "per-install save directory");
            Require(!File.Exists(Path.Combine(Path.GetDirectoryName(saves), "content_load.json")),
                "import created launch configuration");
        }
        string foreign = Path.Combine(temp, "foreign");
        Directory.CreateDirectory(foreign);
        var other = new VictoriaProfile(foreign);
        string existing = Path.Combine(foreign, "content_load.json");
        File.WriteAllText(existing, "unchanged");
        Reject<IOException>(() => other.Prepare(root), "unowned folder");
        Require(File.ReadAllText(existing) == "unchanged", "foreign profile modified");
        string folder = Path.Combine(temp, "한글 경로", "HEXSHIFT");
        var p = new VictoriaProfile(folder);
        string file = Path.Combine(p.PrepareSaveFolder(), "복사.v3");
        File.WriteAllText(file, "private");
        Require(!p.Installed, "save import must not start a game");
        string[] args = p.Prepare(root);
        Require(args.SequenceEqual(new[] { "-debug_mode", "-userdir=" + folder.Replace('\\', '/') }), "isolated launch");
        Require(p.Installed && File.ReadAllText(p.Widget) == VictoriaWidget.Idle, "idle widget installed");
        string addon = Path.Combine(folder, "mod", "hexshift_v3");
        foreach (string fileName in new[] { "common/scripted_guis/hexshift_v3.txt",
            "common/static_modifiers/hexshift_v3.txt", "gui/scripted_widgets/hexshift_v3.txt",
            "localization/korean/hexshift_l_korean.yml", ".metadata/metadata.json" })
            Require(File.Exists(Path.Combine(addon, fileName)), "missing " + fileName);
        using (p.Acquire())
        {
            Reject<InvalidOperationException>(() => p.Acquire(), "simultaneous connection");
            Reject<InvalidOperationException>(() => p.Prepare(root), "launch while active");
        }
        p.Prepare(root);
        Require(File.ReadAllText(file) == "private", "overwrote save");
        Require(!p.IsCurrentRun(DateTime.UtcNow), "normal game accepted");
        File.WriteAllText(p.History, "version old_1_GBR\nversion testnotit\n");
        Require(p.Reply("test") == null, "accepted unrelated or stale marker");
        File.AppendAllText(p.History, "version test_7_GBR_11_2_99_0_44_0\n");
        Require(VictoriaState.Parse(p.Reply("test")).Gold == 11, "history parse");
        File.AppendAllText(p.History, new string(' ', 18000) + "\nversion recent\n");
        Require(p.Reply("test") == null && p.Reply("recent") == "", "history tail bound");
    }

    // Respond to a subset of generated requests the way the isolated game
    // would. Includes stale, missing and refused marker cases.
    sealed class Simulator : IDisposable
    {
        readonly VictoriaProfile profile;
        readonly Thread worker;
        volatile bool stop;
        public volatile bool ignore, blocked;
        public int Ships = 20;
        public volatile int Gold = 10000;
        public int Build;
        public volatile bool Protected;
        public string Last = "";

        public Simulator(VictoriaProfile p)
        {
            profile = p;
            worker = new Thread(Loop) { IsBackground = true };
            worker.Start();
        }

        void Loop()
        {
            while (!stop)
            {
                Thread.Sleep(8);
                if (ignore) continue;
                try
                {
                    string gui = File.ReadAllText(profile.Widget);
                    var match = Regex.Match(gui, "name = \"(hs[a-f0-9]{32})\"");
                    if (!match.Success || match.Groups[1].Value == Last) continue;
                    string marker = match.Groups[1].Value;
                    string answer = "";
                    if (blocked) answer = "_blocked";
                    else if (gui.Contains("GetPlayer.GetGoldReserves"))
                        answer = "_7_GBR_" + Gold + "_5000_20000_0_" + Ships + (Protected ? "_1" : "_0");
                    else
                    {
                        // Inspect only the requested action, not the cancellation
                        // branch in a sibling widget for changed campaigns.
                        int end = gui.IndexOf(" name = \"hs_lost\"", StringComparison.Ordinal);
                        if (end >= 0) gui = gui.Substring(0, end);
                        var amount = Regex.Match(gui, @"\(CFixedPoint\)(\d+)'");
                        if (gui.Contains("hexshift_v3_gold').Execute") && amount.Success)
                            Gold = Int32.Parse(amount.Groups[1].Value);
                        if (gui.Contains("add_supply_ships 10;")) Ships += 10;
                        if (gui.Contains("fastbuild;")) Build++;
                        if (gui.Contains("hexshift_v3_protect').Execute")) Protected = true;
                        if (gui.Contains("hexshift_v3_protected').Execute")) Protected = false;
                    }
                    Last = marker;
                    for (int attempt = 0; !stop; attempt++)
                    {
                        try { File.AppendAllText(profile.History, "version " + marker + answer + "\n"); break; }
                        catch (IOException) { if (attempt >= 20) throw; Thread.Sleep(3); }
                    }
                }
                catch (IOException) { }
            }
        }

        public void Dispose() { stop = true; worker.Join(); }
    }

    static void TestSession(string root, string temp, Dictionary<string, Feature> rows)
    {
        var path = Path.Combine(temp, "session");
        var p = new VictoriaProfile(path);
        using (var m = new VictoriaModule(path, 800))
        using (var process = Process.GetCurrentProcess())
        {
            m.Initialize(new GameSpec { kind = "trainer", assistedLaunch = true }, rows, root, temp,
                (a,b,c) => { }, s => { }, () => { });
            Action connect = () => m.Connect(process, "", CancellationToken.None).GetAwaiter().GetResult();
            Reject<InvalidOperationException>(connect, "plain launch");
            m.PrepareLaunch();
            Directory.CreateDirectory(Path.Combine(path, "logs"));
            File.WriteAllText(Path.Combine(path, "logs", "system.log"), "new");
            using (var sim = new Simulator(p))
            {
                sim.blocked = true;
                Reject<InvalidOperationException>(connect, "blocked game");
                Require(!m.Connected, "blocked game connected");
                sim.blocked = false;
                sim.ignore = true;
                using (var cancel = new CancellationTokenSource(55))
                    Reject<OperationCanceledException>(() => m.Connect(process, "", cancel.Token).GetAwaiter().GetResult(),
                        "cancel loading");
                Require(File.ReadAllText(p.Widget) == VictoriaWidget.Idle, "pending request after cancel");
                try { connect(); throw new Exception("missing handshake accepted"); }
                catch (InvalidOperationException e) { Require(m.WaitingForGame(e.Message), "waiting for game"); }
                sim.ignore = false;
                connect();
                Require(m.Connected && m.Country == "GBR" && m.Current(rows["V3_gold"]) == 10000, "ready snapshot");
                var gold = rows["V3_gold"];
                gold.value = 90000;
                Reject<InvalidOperationException>(() => m.Apply(gold, true).GetAwaiter().GetResult(), "diminishing returns");
                Require(m.Connected && !m.Busy, "lost session on range error");
                gold.value = 0;
                m.Apply(gold, true).GetAwaiter().GetResult();
                Require(m.Current(gold) == 0, "zero target");
                // The desktop still shows zero, but the economy has advanced.
                sim.Gold = 150000;
                m.ApplyStep(gold, true).GetAwaiter().GetResult();
                Require(sim.Gold == 50000 && gold.value == 50000, "stale minimum must preserve decrease");
                Reject<InvalidOperationException>(() => m.ApplyStep(rows["V3_health"], false)
                    .GetAwaiter().GetResult(), "step must only target a numeric feature");
                var supply = rows["V3_supply"];
                m.Apply(supply, true).GetAwaiter().GetResult();
                Require(sim.Ships == 30, "one-shot ship count");
                var health = rows["V3_health"];
                var build = rows["V3_build"];
                m.Apply(health, true).GetAwaiter().GetResult();
                m.Apply(health, true).GetAwaiter().GetResult();
                m.Apply(build, true).GetAwaiter().GetResult();
                Require(sim.Protected && m.Enabled(health) && m.Enabled(build), "active features");
                m.Cancel();
                m.Disconnect();
                Require(!sim.Protected && sim.Build == 2 && sim.Ships == 30, "cleanup effects");
                Require(!m.Connected && !m.Enabled(build) && !process.HasExited && !m.Busy, "disconnect");
                connect();
                sim.ignore = true;
                Reject<InvalidOperationException>(() => m.Apply(build, true).GetAwaiter().GetResult(), "unacknowledged action");
                Require(!m.Connected && !m.Busy && sim.Build == 2, "unknown result must not be retried");
            }
        }
    }

    static void Main(string[] args)
    {
        string temp = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "hexshift-victoria-" +
            Guid.NewGuid().ToString("N"))).FullName;
        try
        {
            var rows = Load(args[0]);
            TestPlans(rows);
            TestProfile(args[0], temp);
            TestSession(args[0], temp, rows);
            Console.WriteLine("PASS Victoria 3: {0} checks, temp profile only", checks);
        }
        finally { Directory.Delete(temp, true); }
    }
}
