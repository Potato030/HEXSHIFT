using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// Extracted only into Inno's private temporary directory. The installation
// never owns the user profile, and no operation accepts a deletion pattern.
internal static class InstallLayout
{
    sealed class Manifest {
        public string version { get; set; }
        public string layout { get; set; }
        public string appSha256 { get; set; }
        public string[] runtimeFiles { get; set; }
        public string[] legacyFiles { get; set; }
    }
    sealed class Package { public string name { get; set; } public string main { get; set; } public string version { get; set; } }
    const string ManifestFile = "resources/BUILD-MANIFEST.json";
    const string OldManifest = "BUILD-MANIFEST.json";
    const string Archive = "resources/app.asar";
    const string PackageFile = "resources/app/package.json";
    const string Marker = "current.version";
    const string Number = @"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}";
    static readonly string[] Outer = { "HEXSHIFT.exe", "README.txt", Marker };
    static readonly string Temp = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Ticket = Path.Combine(Temp, "layout-transaction.txt");
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 524288, RecursionLimit = 16 };
    static string Root, Bin, Incoming, ExpectedHash;
    static HashSet<string> Expected, Legacy;

    static void Require(bool value, string message)
    {
        if (!value) throw new InvalidDataException(message);
    }

    static string At(string dir, string name)
    {
        string path = Path.GetFullPath(Path.Combine(dir, name));
        Require(path.StartsWith(dir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase), "Unexpected file path.");
        return path;
    }

    static void Plain(string path)
    {
        Require((File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0, "Linked path: " + path);
    }

    static string Read(string file, int limit = 524288)
    {
        Plain(file);
        Require(new FileInfo(file).Length <= limit, "Invalid metadata size.");
        return File.ReadAllText(file).Trim();
    }

    // Traverse actual entries, never paths supplied by an old manifest. Reject a
    // junction before visiting its children, including links in a foreign bin.
    static IEnumerable<string> Files(string dir, string prefix = "", int depth = 0)
    {
        Plain(dir);
        Require(depth < 16, "Unexpected folder depth.");
        foreach (var entry in new DirectoryInfo(dir).EnumerateFileSystemInfos()) {
            Plain(entry.FullName);
            var name = prefix + entry.Name;
            if (entry is DirectoryInfo) {
                foreach (var file in Files(entry.FullName, name + "/", depth + 1)) yield return file;
            } else yield return name;
        }
    }

    static bool Product(string file, string version, string description)
    {
        Plain(file);
        var info = FileVersionInfo.GetVersionInfo(file);
        return (info.ProductName ?? "").Trim() == "HEXSHIFT" &&
               (info.FileDescription ?? "").Trim() == description &&
               new Version(info.FileMajorPart, info.FileMinorPart, info.FileBuildPart).ToString() == version;
    }

    static Manifest Identify(string directory, string version)
    {
        var manifest = Json.Deserialize<Manifest>(Read(At(directory, OldManifest)));
        var package = Json.Deserialize<Package>(Read(At(directory, PackageFile), 65536));
        Require(manifest != null && manifest.version == version && package != null &&
                package.name == "hexshift-desktop" && package.main == "electron/main.cjs" &&
                package.version == version && Product(At(directory, "HEXSHIFT.exe"), version, "HEXSHIFT"),
                "Unrecognized HEXSHIFT runtime: " + directory);
        return manifest;
    }

    static Manifest IdentifyRoot(string version)
    {
        var manifest = Json.Deserialize<Manifest>(Read(At(Root, ManifestFile)));
        Require(manifest != null && manifest.layout == "root-asar" && manifest.version == version &&
                Product(At(Root, "HEXSHIFT.exe"), version, "HEXSHIFT"),
                "Unrecognized HEXSHIFT installation.");
        return manifest;
    }

    static HashSet<string> Inventory(Manifest manifest, bool bin)
    {
        var files = new HashSet<string>(manifest.runtimeFiles ?? new string[0], StringComparer.OrdinalIgnoreCase);
        Require(files.Contains("HEXSHIFT.exe") && files.Contains(bin ? PackageFile : Archive) &&
                files.Contains(bin ? "resources/engine/HEXSHIFT.Engine.exe" : "resources/bin/HEXSHIFT.Engine.exe") &&
                files.Contains(bin ? "resources/ExtractUpdate.exe" : "resources/bin/ExtractUpdate.exe") &&
                (bin || (files.Contains("locales/ko.pak") && files.Contains("resources/app.asar.unpacked/assets/icons/hexshift.ico"))),
                "Incomplete file inventory.");
        files.Add(bin ? OldManifest : ManifestFile);
        return files;
    }

    static void EmptyParents(string path, string boundary)
    {
        var dir = new DirectoryInfo(Path.GetDirectoryName(path));
        while (dir != null && !dir.FullName.Equals(boundary, StringComparison.OrdinalIgnoreCase)) {
            Require(dir.FullName.StartsWith(boundary + "\\", StringComparison.OrdinalIgnoreCase), "Unexpected parent.");
            Plain(dir.FullName);
            if (dir.EnumerateFileSystemInfos().Any()) return;
            dir.Delete(false);
            dir = dir.Parent;
        }
    }

    static void Unlocked(string file)
    {
        Plain(file);
        using (File.Open(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
    }

    static string Snapshot()
    {
        string[] data = Read(Ticket).Split('\n');
        Require(data.Length >= 3 && data[0] == Root && data[1] == Incoming &&
                Regex.IsMatch(data[2], @"\A[0-9a-f]{32}\z"), "Wrong install transaction.");
        return At(Root, ".hexshift-replace-" + data[2]);
    }

    // Only inspect the two Electron subtrees and managed top-level files. A
    // profile, unrelated bin, uninstaller or active setup may share the root.
    static IEnumerable<string> RootFiles()
    {
        if (!Directory.Exists(Root)) yield break;
        foreach (var dir in new[] { "locales", "resources" }) {
            var folder = At(Root, dir);
            Require(!File.Exists(folder), "File blocks folder: " + dir);
            if (Directory.Exists(folder))
                foreach (var name in Files(folder, dir + "/")) yield return name;
        }
        foreach (var file in new DirectoryInfo(Root).EnumerateFiles()) {
            if (!Expected.Contains(file.Name) && !RuntimeFiles.Root.Contains(file.Name) &&
                !Outer.Contains(file.Name, StringComparer.OrdinalIgnoreCase)) continue;
            Plain(file.FullName);
            yield return file.Name;
        }
    }

    static void Begin()
    {
        Require(!File.Exists(Ticket), "Transaction already started.");
        string marker = At(Root, Marker);
        string previous = File.Exists(marker) ? Read(marker, 128) : "";
        string version = previous.StartsWith("electron-", StringComparison.Ordinal) ? previous.Substring(9) : previous;
        bool legacy = previous != version;
        Require((previous == "" && !File.Exists(marker) && !File.Exists(At(Root, "HEXSHIFT.exe"))) ||
                (Regex.IsMatch(version, @"\A" + Number + @"\z") &&
                new Version(version) <= new Version(Incoming)), "Invalid installed version.");

        var existing = RootFiles().ToArray();
        var owned = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (legacy) {
            string old = At(Root, previous);
            Plain(old);
            Unlocked(At(old, "HEXSHIFT.exe"));
        } else if (previous != "") {
            if (File.Exists(At(Root, ManifestFile))) {
                var prior = Inventory(IdentifyRoot(version), false);
                foreach (var name in existing)
                    if (prior.Contains(name)) owned.Add(name);
            } else {
                // 2.0.21 has a launcher and a separately inventoried bin.
                var files = Files(Bin).ToArray();
                var prior = Inventory(Identify(Bin, version), true);
                foreach (var name in files)
                    if (prior.Contains(name)) owned.Add("bin/" + name);
            }
        }
        if (previous != "") {
            foreach (var name in Outer)
                if (File.Exists(At(Root, name))) owned.Add(name);
        }
        foreach (var name in Expected.Concat(Outer)) {
            var target = At(Root, name);
            Require(!Directory.Exists(target) && (!File.Exists(target) || owned.Contains(name)),
                    "A non-application file occupies " + name);
        }
        foreach (var name in owned) Unlocked(At(Root, name));

        string id = Guid.NewGuid().ToString("N");
        string save = At(Root, ".hexshift-replace-" + id);
        Require(!Directory.Exists(save) && !File.Exists(save), "Snapshot already exists.");
        File.WriteAllText(Ticket, Root + "\n" + Incoming + "\n" + id + "\n" + String.Join("\n", owned));
        if (previous == "") return;
        try {
            // Move only known files, on the same volume. Keep the old marker
            // readable until the verified candidate can replace it.
            foreach (var name in owned) {
                string source = At(Root, name), target = At(save, name);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                if (name == Marker) File.Copy(source, target);
                else {
                    File.Move(source, target);
                    EmptyParents(source, Root);
                }
            }
        } catch {
            EndSnapshot(true);
            throw;
        }
    }

    static void EndSnapshot(bool restore)
    {
        string save = Snapshot();
        if (Directory.Exists(save)) {
            var owned = new HashSet<string>(Read(Ticket).Split('\n').Skip(3), StringComparer.OrdinalIgnoreCase);
            var saved = Files(save).OrderBy(name => name == Marker ? 1 : 0).ToArray();
            Require(owned.IsSupersetOf(saved), "Unexpected backup entry.");
            if (restore) {
                RootFiles().ToArray();
                if (saved.Any(n => n.StartsWith("bin/", StringComparison.Ordinal)) && Directory.Exists(Bin))
                    Files(Bin).ToArray();
            }
            foreach (var name in saved) {
                string file = At(save, name);
                if (restore) {
                    string original = At(Root, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(original));
                    if (File.Exists(original)) {
                        Plain(original);
                        File.Replace(file, original, null);
                    } else File.Move(file, original);
                } else File.Delete(file);
                EmptyParents(file, Root);
            }
            if (Directory.Exists(save) && !Directory.EnumerateFileSystemEntries(save).Any()) Directory.Delete(save);
        }
        File.Delete(Ticket);
    }

    static void Verify()
    {
        Snapshot();
        var installed = new HashSet<string>(RootFiles(), StringComparer.OrdinalIgnoreCase);
        Require(Expected.IsSubsetOf(installed), "Missing runtime files.");
        var manifest = IdentifyRoot(Incoming);
        Require(Expected.SetEquals(Inventory(manifest, false)) && manifest.appSha256 == ExpectedHash,
                "The installed runtime differs from the incoming package.");
        using (var sha = System.Security.Cryptography.SHA256.Create())
        using (var stream = File.OpenRead(At(Root, Archive))) {
            string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
            Require(hash == ExpectedHash, "Invalid application archive.");
        }
    }

    // Older releases did not list all runtime files. Match against the trusted
    // incoming package and the retired filenames used by these builds.
    static bool LegacyFile(string name)
    {
        return Legacy.Contains(name) || name == OldManifest || name == "resources/app/shared/games.json" ||
            name == "resources/app/electron/library-catalog.cjs" ||
            Regex.IsMatch(name, @"\Aresources/app/dist/assets/index-[\w-]{8}\.(css|js)\z");
    }

    static void Retire(string folder, string version)
    {
        var files = Files(folder).Where(LegacyFile).ToArray();
        Identify(folder, version);
        foreach (var name in files) Unlocked(At(folder, name));
        foreach (var name in files) {
            var file = At(folder, name);
            File.Delete(file);
            EmptyParents(file, Root);
        }
    }

    static void Cleanup()
    {
        foreach (var dir in new DirectoryInfo(Root).GetDirectories()) {
            try {
                var old = Regex.Match(dir.Name, @"\Aelectron-(" + Number + @")\z");
                var stage = Regex.Match(dir.Name, @"\A\.hexshift-update-(" + Number + @")-[A-Za-z0-9]{6}\z");
                if (!old.Success && !stage.Success) continue;
                string version = (old.Success ? old : stage).Groups[1].Value;
                if (new Version(version) > new Version(Incoming)) continue;
                Plain(dir.FullName);
                if (old.Success) Retire(dir.FullName, version);
                else {
                    string file = At(dir.FullName, "HEXSHIFT-Setup.exe");
                    if (File.Exists(file) && Product(file, version, "HEXSHIFT Setup")) File.Delete(file);
                    if (!dir.EnumerateFileSystemInfos().Any()) dir.Delete(false);
                }
            } catch (Exception error) {
                // Unrelated, linked or still in use. Never force a removal.
                Console.Error.WriteLine(error.Message);
            }
        }
        string backup = At(Root, "current.version.previous");
        if (File.Exists(backup)) {
            var m = Regex.Match(Read(backup, 128), @"\Aelectron-(" + Number + @")\z");
            if (m.Success && new Version(m.Groups[1].Value) <= new Version(Incoming)) File.Delete(backup);
        }
    }

    static int Main(string[] args)
    {
        try {
            Require(args.Length == 3 && Regex.IsMatch(args[2], @"\A" + Number + @"\z"), "Expected action, installation and version.");
            Root = Path.GetFullPath(args[1]).TrimEnd('\\');
            Require(Regex.IsMatch(Root, @"\A[A-Za-z]:\\.+") && !Root.Contains("\n"), "Expected a local installation folder.");
            for (var d = new DirectoryInfo(Root); d != null; d = d.Parent)
                if (d.Exists) Plain(d.FullName);
            Bin = At(Root, "bin");
            Incoming = args[2];
            var inventory = Json.Deserialize<Manifest>(Read(At(Temp, "incoming.json")));
            Require(inventory != null && inventory.version == Incoming, "Incorrect package metadata.");
            Require(inventory.layout == "root-asar" && inventory.appSha256 != null &&
                    Regex.IsMatch(inventory.appSha256, @"\A[0-9a-f]{64}\z"), "Invalid archive metadata.");
            ExpectedHash = inventory.appSha256;
            Expected = Inventory(inventory, false);
            Legacy = new HashSet<string>(inventory.legacyFiles ?? new string[0], StringComparer.OrdinalIgnoreCase);
            switch (args[0]) {
                case "begin": Begin(); break;
                case "verify": Verify(); break;
                case "rollback": EndSnapshot(true); break;
                case "commit":
                    Require(Read(At(Root, Marker), 128) == Incoming, "Installation marker was not committed.");
                    Verify();
                    EndSnapshot(false);
                    Cleanup();
                    break;
                default: throw new ArgumentException("Unknown transaction phase.");
            }
            return 0;
        } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
