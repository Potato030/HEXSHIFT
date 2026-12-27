using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using HEXSHIFT.Engine;

static class RuntimeReliabilityTests
{
    static int count;
    static void Check(bool ok, string name)
    {
        if (!ok) throw new Exception(name);
        count++;
    }

    static void Discovery(string dir)
    {
        var a = Path.Combine(dir, "locked");
        var b = Path.Combine(dir, "available");
        foreach (string basePath in new[]{a, b}) Directory.CreateDirectory(Path.Combine(basePath, "steamapps"));
        string locked = Path.Combine(a, "steamapps", "libraryfolders.vdf");
        File.WriteAllText(locked, "\"path\" \"P:\\\\hidden\"");
        File.WriteAllText(Path.Combine(b, "steamapps", "libraryfolders.vdf"), "\"path\" \"D:\\\\library\"");
        var roots = new HashSet<string> { a, b };
        var logs = new List<string>();
        using (File.Open(locked, FileMode.Open, FileAccess.Read, FileShare.None))
            SteamLibraries.Expand(roots, logs.Add);
        Check(logs.Count == 1, "record locked library once");
        Check(roots.Contains(@"D:\library") && !roots.Contains(@"P:\hidden"), "continue scanning readable libraries");
        SteamLibraries.Expand(roots, logs.Add);
        Check(roots.Contains(@"P:\hidden"), "recover unlocked library");
    }

    static void LogBounds(string dir)
    {
        foreach (string name in new[] { "native-actions.log", "errors.log" })
        {
            var path = Path.Combine(dir, name);
            File.WriteAllText(path, new string('x', LocalLog.Limit + 1) + "\nexisting\n");
            LocalLog.Append(dir, name, "first");
            Check(File.ReadAllText(path + ".1") == "existing\n", "trim oversized legacy log");
            for (int i=0; i<80; i++) LocalLog.Append(dir, name, new string('한', 17000));
            Check(Directory.GetFiles(dir, name + "*").Length == 2, "only one previous log");
            foreach (string file in new[] {path, path + ".1"})
                Check(new FileInfo(file).Length <= LocalLog.Limit && !File.ReadAllText(file).Contains("\uFFFD"), "bounded UTF-8 logs");
        }
    }

    static void StateEvents()
    {
        var json = new JavaScriptSerializer();
        var feed = new StateFeed();
        var rows = new object[] {new {id="a", value=1}, new {id="b", value=2}};
        var profile = new List<string>();
        var s = new Dictionary<string,object> {{"game","eu4"}, {"features",rows}, {"pins",profile} };
        Func<string> next = () => json.Serialize(feed.Next(s));
        Check(next().Contains("\"event\":\"state\""), "start with full state");
        var idle = next();
        Check(idle.Length < 64 && idle.Contains("heartbeat"), "small idle heartbeat");
        rows[0] = new {id="a", value=3};
        profile.Add("eu4:a");
        var patch = next();
        Check(patch.Contains("statePatch") && patch.Contains("\"value\":3") && !patch.Contains("\"id\":\"b\""), "only changed rows");
        Check(patch.Contains("eu4:a"), "settings mutated in place");
        Check(next().Contains("heartbeat"), "unchanged after update");
        s["game"] = "eu5";
        Check(next().Contains("\"event\":\"state\""), "new game gets complete state");
        feed.Reset();
        Check(next().Contains("\"event\":\"state\""), "explicit resync");
    }

    static void Main()
    {
        string temp = Path.Combine(Path.GetTempPath(), "hexshift-runtime-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        try
        {
            Discovery(temp);
            LogBounds(temp);
            StateEvents();
            Console.WriteLine("Runtime reliability: {0} checks passed using temporary data.", count);
        }
        finally { Directory.Delete(temp, true); }
    }
}
