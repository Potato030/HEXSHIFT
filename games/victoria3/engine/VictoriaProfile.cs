using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine.Victoria3
{
    // Only the separate -userdir belongs to the trainer. Never rewrite a launcher
    // playset, the Steam install, the normal console history or a user's saves.
    sealed class VictoriaProfile
    {
        internal const string WidgetName = "hexshift_v3";
        const string Owner = "HEXSHIFT Victoria 3 profile v1";
        static readonly Encoding PdxText = new UTF8Encoding(true);
        static readonly Encoding JsonText = new UTF8Encoding(false);
        readonly string folder;
        readonly string addon;

        internal VictoriaProfile(string directory)
        {
            folder = Path.GetFullPath(directory);
            addon = Path.Combine(folder, "mod", WidgetName);
        }

        internal string Folder { get { return folder; } }
        internal string History { get { return Path.Combine(folder, "console_history.txt"); } }
        internal string Widget { get { return Path.Combine(addon, "gui", WidgetName + ".gui"); } }
        string Stamp { get { return Path.Combine(folder, ".hexshift-profile"); } }

        internal bool Installed
        {
            get
            {
                CheckPath(Stamp);
                CheckPath(Widget);
                return File.Exists(Stamp) && File.ReadAllText(Stamp) == Owner && File.Exists(Widget);
            }
        }

        static void CheckEntry(string path)
        {
            if ((File.Exists(path) || Directory.Exists(path)) &&
                (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("연동 폴더의 연결 경로를 확인하세요.");
        }

        void CheckPath(string path)
        {
            for (string current = path; current != null; current = Path.GetDirectoryName(current))
            {
                CheckEntry(current);
                if (String.Equals(current, folder, StringComparison.OrdinalIgnoreCase)) return;
            }
            throw new IOException("연동 폴더를 확인하세요.");
        }

        void Write(string path, string content, Encoding encoding)
        {
            CheckPath(path);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllText(temp, content, encoding);
                // Victoria may still have the previous GUI open when it
                // acknowledges a request. Retry only the blocked rename, with
                // exactly the same marker, never the game action.
                for (int attempt = 0; ; ++attempt)
                {
                    try
                    {
                        if (File.Exists(path)) File.Replace(temp, path, null);
                        else File.Move(temp, path);
                        break;
                    }
                    catch (IOException error)
                    {
                        int code = error.HResult & 0xffff;
                        if (attempt >= 10 || !File.Exists(temp) ||
                            (code != 32 && code != 33 && code != 1175 && code != 1176)) throw;
                        Thread.Sleep(15 + attempt * 5);
                    }
                }
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }

        void InstallScripts(string resources)
        {
            var controls = new StringBuilder(File.ReadAllText(Path.Combine(resources, "victoria3_controls.txt")));
            string speed = File.ReadAllText(Path.Combine(resources, "victoria3_speed.txt"));
            foreach (string id in VictoriaActions.Speeds)
                controls.AppendLine().AppendLine(speed.Replace("@speed@", id.Substring(3)));
            Write(Path.Combine(addon, "common", "scripted_guis", "hexshift_v3.txt"), controls.ToString(), PdxText);
            Write(Path.Combine(addon, "common", "static_modifiers", "hexshift_v3.txt"),
                File.ReadAllText(Path.Combine(resources, "victoria3_units.txt")), PdxText);
        }

        internal string PrepareSaveFolder()
        {
            CheckPath(Stamp);
            Directory.CreateDirectory(folder);
            if (!File.Exists(Stamp) && Directory.GetFileSystemEntries(folder).Length != 0 ||
                File.Exists(Stamp) && File.ReadAllText(Stamp) != Owner)
                throw new IOException("연동 폴더에 기존 파일이 있습니다. 폴더를 확인하세요.");
            if (!File.Exists(Stamp)) Write(Stamp, Owner, JsonText);
            string saveFolder = Path.Combine(folder, "save games");
            CheckPath(saveFolder);
            Directory.CreateDirectory(saveFolder);
            return saveFolder;
        }

        internal string[] Prepare(string root)
        {
            PrepareSaveFolder();
            using (Acquire())
                return Install(root);
        }

        string[] Install(string root)
        {
            var json = new JavaScriptSerializer();
            Write(Path.Combine(addon, ".metadata", "metadata.json"), json.Serialize(new {
                name = "HEXSHIFT · Victoria 3", id = WidgetName, version = "1.1",
                supported_game_version = "1.15.*", tags = new[] { "Utilities" },
                short_description = "HEXSHIFT", relationships = new object[0], game_custom_data = new { }
            }), JsonText);
            InstallScripts(Path.Combine(root, "resources"));
            Write(Path.Combine(addon, "localization", "korean", "hexshift_l_korean.yml"),
                "l_korean:\n hexshift_v3_unit_health: \"유닛 회복\"\n" +
                " hexshift_v3_fast_build: \"빠른 건축\"\n hexshift_v3_fast_ships: \"빠른 함선 건조\"\n" +
                " hexshift_v3_fast_enact: \"빠른 제정\"\n hexshift_v3_fast_incorporate: \"빠른 편입\"\n" +
                " hexshift_v3_fast_institutions: \"빠른 제도\"\n hexshift_v3_fast_movements: \"빠른 부대 이동\"\n", PdxText);
            Write(Path.Combine(addon, "localization", "english", "hexshift_l_english.yml"),
                "l_english:\n hexshift_v3_unit_health: \"Unit recovery\"\n" +
                " hexshift_v3_fast_build: \"Fast construction\"\n hexshift_v3_fast_ships: \"Fast shipbuilding\"\n" +
                " hexshift_v3_fast_enact: \"Fast enactment\"\n hexshift_v3_fast_incorporate: \"Fast incorporation\"\n" +
                " hexshift_v3_fast_institutions: \"Fast institutions\"\n hexshift_v3_fast_movements: \"Fast movement\"\n", PdxText);
            Write(Path.Combine(addon, "gui", "scripted_widgets", "hexshift_v3.txt"),
                "gui/hexshift_v3.gui = hexshift_v3\n", PdxText);
            Write(Widget, VictoriaWidget.Idle, PdxText);
            Write(Path.Combine(folder, "content_load.json"), json.Serialize(new {
                enabledMods = new[] { new { path = addon } },
                enabledUGC = new object[0], disabledDLC = new object[0]
            }), JsonText);
            return new[] { "-debug_mode", "-userdir=" + folder.Replace('\\', '/') };
        }

        // Keep the game file complete even when its file watcher runs mid-write.
        internal void Publish(string widget)
        {
            if (!Installed) throw new InvalidOperationException("HEXSHIFT에서 Victoria 3를 실행하세요.");
            Write(Widget, widget, PdxText);
        }

        internal FileStream Acquire()
        {
            var path = Path.Combine(folder, ".hexshift-session");
            CheckPath(path);
            try { return File.Open(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) { throw new InvalidOperationException("다른 HEXSHIFT에서 연결 중입니다."); }
        }

        // Only look for this request's version marker in the private profile.
        // Other entries (including commands typed by the player) are never logged.
        internal string Reply(string marker)
        {
            CheckPath(History);
            try
            {
                using (var stream = new FileStream(History, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    if (stream.Length > 16384) stream.Seek(-16384, SeekOrigin.End);
                    using (var lines = new StreamReader(stream, Encoding.UTF8))
                    {
                        string line;
                        string prefix = "version " + marker;
                        while ((line = lines.ReadLine()) != null)
                            if (line == prefix || line.StartsWith(prefix + "_", StringComparison.Ordinal))
                                return line.Substring(prefix.Length);
                    }
                }
            }
            catch (IOException) { } // The game replaces its history file between commands.
            return null;
        }

        internal bool IsCurrentRun(DateTime startUtc)
        {
            string log = Path.Combine(folder, "logs", "system.log");
            CheckPath(log);
            return Installed && File.Exists(log) && File.GetLastWriteTimeUtc(log) >= startUtc.AddSeconds(-1);
        }
    }
}
