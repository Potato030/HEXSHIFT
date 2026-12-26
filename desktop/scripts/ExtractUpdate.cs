using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

// Verify a Windows installer or stage a ZIP. Never launch it or edit the installation marker.
internal static class ExtractUpdate
{
    const long MaxDownload = 512L * 1024 * 1024;
    const long MaxExpanded = 1024L * 1024 * 1024;
    const string Package = "resources/BUILD-MANIFEST.json";
    const string Archive = "resources/app.asar";
    const string Engine = "resources/bin/HEXSHIFT.Engine.exe";
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly Regex Reserved = new Regex(
        @"^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3]) *(\.|\z)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static void Require(bool allowed, string reason)
    {
        if (!allowed) throw new InvalidDataException(reason);
    }

    static void CheckPart(string part)
    {
        Require(part.Length > 0 && part.Length <= 255 &&
                part.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 &&
                !part.EndsWith(".", StringComparison.Ordinal) &&
                !part.EndsWith(" ", StringComparison.Ordinal) &&
                !Reserved.IsMatch(part), "Invalid Windows path component.");
    }

    static string LocalPath(string path)
    {
        Require(Regex.IsMatch(path, @"^[A-Za-z]:[\\/]"), "Expected an absolute local path.");
        foreach (string part in path.Substring(3).Split('\\', '/')) CheckPart(part);
        return Path.GetFullPath(path);
    }

    static void CheckParents(string directory)
    {
        for (var d = new DirectoryInfo(directory); d != null; d = d.Parent)
            Require(d.Exists && (d.Attributes & FileAttributes.ReparsePoint) == 0,
                    "Missing directory or linked path.");
    }

    static void VerifyDigest(FileStream source, string expected)
    {
        using (var sha = SHA256.Create())
        {
            string digest = BitConverter.ToString(sha.ComputeHash(source)).Replace("-", "");
            Require(string.Equals(digest, expected, StringComparison.OrdinalIgnoreCase), "Digest mismatch.");
        }
        source.Position = 0;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct FileInformation
    {
        public FileAttributes Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
        public uint VolumeSerial, SizeHigh, SizeLow, NumberOfLinks, FileIndexHigh, FileIndexLow;
    }

    [DllImport("kernel32.dll")]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInformation info);

    static void VerifySetup(string[] args)
    {
        Require(args.Length == 4, "Expected --verify-setup, executable, SHA-256 and version.");
        string path = LocalPath(args[1]);
        Require(Path.GetExtension(path).Equals(".exe", StringComparison.OrdinalIgnoreCase) &&
                Regex.IsMatch(args[2], @"\A[0-9a-f]{64}\z") &&
                Regex.IsMatch(args[3], @"\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}\z"),
                "Invalid setup name, digest or version.");
        CheckParents(Path.GetDirectoryName(path));
        const FileAttributes invalid = FileAttributes.ReparsePoint | FileAttributes.Directory | FileAttributes.Device;
        Require((File.GetAttributes(path) & invalid) == 0, "Invalid installer path.");

        // Deny writes and replacement until both the digest and version resource have been checked.
        using (var source = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var reader = new BinaryReader(source))
        {
            FileInformation info;
            Require(GetFileInformationByHandle(source.SafeFileHandle, out info) &&
                    info.NumberOfLinks == 1 && (info.Attributes & invalid) == 0, "Linked or invalid installer.");
            Require(source.Length >= 4096 && source.Length <= MaxDownload, "Invalid installer size.");
            VerifyDigest(source, args[2]);
            Require(reader.ReadUInt16() == 0x5a4d, "Invalid MZ signature.");
            source.Position = 0x3c;
            int header = reader.ReadInt32();
            Require(header >= 64 && header <= source.Length - 24, "Invalid PE header position.");
            source.Position = header;
            Require(reader.ReadUInt32() == 0x4550, "Invalid PE signature.");
            source.Position = header + 22;
            // IMAGE_FILE_EXECUTABLE_IMAGE must be set and IMAGE_FILE_DLL must be clear.
            Require((reader.ReadUInt16() & 0x2002) == 2, "Not a PE executable.");
            var meta = FileVersionInfo.GetVersionInfo(path);
            // Inno Setup may pad PE version strings to a fixed width.
            Require((meta.ProductName ?? "").TrimEnd(' ') == "HEXSHIFT", "Unexpected installer product.");
            Require(new Version(meta.FileMajorPart, meta.FileMinorPart, meta.FileBuildPart,
                                meta.FilePrivatePart) == new Version(args[3] + ".0"),
                    "Unexpected installer version.");
        }
    }

    static bool IsFolder(ZipArchiveEntry entry)
    {
        bool folder = entry.FullName.EndsWith("/", StringComparison.Ordinal);
        int attributes = entry.ExternalAttributes;
        int kind = (attributes >> 16) & 0xf000;
        Require((attributes & (int)FileAttributes.ReparsePoint) == 0 &&
                (kind == 0 || kind == (folder ? 0x4000 : 0x8000)) &&
                (folder || (attributes & (int)FileAttributes.Directory) == 0) &&
                (!folder || entry.Length == 0), "Link, special file or inconsistent directory entry.");
        return folder;
    }

    // Never trust just the directory's advertised length when reading compressed data.
    static void CopyEntry(ZipArchiveEntry entry, Stream output, byte[] buffer)
    {
        long remaining = entry.Length;
        using (var input = entry.Open())
        {
            int count;
            while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                remaining -= count;
                Require(remaining >= 0, "Oversized ZIP entry.");
                output.Write(buffer, 0, count);
            }
        }
        Require(remaining == 0, "Truncated ZIP entry.");
    }

    static void Unpack(ZipArchive archive, string stage, string version)
    {
        string archiveHash = null;
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var buffer = new byte[81920];
        long remaining = MaxExpanded;
        bool marker = false, app = false, engine = false, package = false, asar = false, locale = false;
        Require(archive.Entries.Count <= 4096, "Too many ZIP entries.");
        foreach (var entry in archive.Entries)
        {
            bool directory = IsFolder(entry);
            string name = entry.FullName;
            if (directory) name = name.Substring(0, name.Length - 1);
            Require(name.Length <= 512 && name.IndexOf('\\') < 0 && name.IndexOf('~') < 0 &&
                    seen.Add(name), "Invalid or duplicate ZIP path.");
            foreach (string part in name.Split('/')) CheckPart(part);
            Require(entry.Length >= 0 && entry.Length <= remaining, "Expanded size limit exceeded.");
            remaining -= entry.Length;

            // These belong to the outer distribution and must never overwrite local files.
            if (!directory && name == "current.version")
            {
                Require(entry.Length <= 128, "Invalid version marker.");
                using (var bytes = new MemoryStream())
                {
                    CopyEntry(entry, bytes, buffer);
                    marker = Utf8.GetString(bytes.ToArray()).TrimStart('\uFEFF').TrimEnd('\r','\n') == version;
                }
                continue;
            }
            if (!directory && name == "README.txt")
            {
                CopyEntry(entry, Stream.Null, buffer);
                continue;
            }
            if (directory && (name == "resources" || name == "locales")) continue;
            Require((!directory && RuntimeFiles.Root.Contains(name)) ||
                    name.StartsWith("resources/", StringComparison.Ordinal) ||
                    name.StartsWith("locales/", StringComparison.Ordinal), "Unexpected package root.");
            Require(!name.EndsWith("/HEXSHIFT.exe", StringComparison.OrdinalIgnoreCase), "Nested application.");
            string relative = name;
            string target = Path.GetFullPath(Path.Combine(stage, relative.Replace('/', '\\')));
            Require(target.StartsWith(stage + "\\", StringComparison.OrdinalIgnoreCase), "Path escapes staging.");
            string parent = directory ? target : Path.GetDirectoryName(target);
            Directory.CreateDirectory(parent);
            CheckParents(parent);
            if (directory) continue;
            if (relative == Package) Require(entry.Length <= 524288, "Oversized application manifest.");
            using (var file = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                CopyEntry(entry, file, buffer);
            if (relative == "HEXSHIFT.exe") app = entry.Length > 0;
            if (relative == Engine) engine = entry.Length > 0;
            if (relative == Archive) asar = entry.Length > 0;
            if (relative == "locales/ko.pak") locale = entry.Length > 0;
            if (relative == Package)
            {
                var json = new JavaScriptSerializer { MaxJsonLength = 524288, RecursionLimit = 16 };
                var fields = json.DeserializeObject(Utf8.GetString(File.ReadAllBytes(target)).TrimStart('\uFEFF'))
                    as Dictionary<string, object>;
                object actual, layout, hash;
                package = fields != null && fields.TryGetValue("version", out actual) && actual as string == version &&
                    fields.TryGetValue("layout", out layout) && layout as string == "root-asar";
                if (fields != null && fields.TryGetValue("appSha256", out hash)) archiveHash = hash as string;
            }
        }
        Require(marker && app && engine && package && asar && locale && archiveHash != null &&
                Regex.IsMatch(archiveHash, @"\A[0-9a-f]{64}\z"), "Incomplete release or mismatched version.");
        using (var source = File.OpenRead(Path.Combine(stage, Archive))) VerifyDigest(source, archiveHash);
    }

    static void Stage(string[] args)
    {
        Require(args.Length == 4, "Expected ZIP, SHA-256, destination and version.");
        string zip = LocalPath(args[0]), destination = LocalPath(args[2]), version = args[3];
        Require(Regex.IsMatch(args[1], @"\A[0-9a-fA-F]{64}\z") &&
                Regex.IsMatch(version, @"\A(0|[1-9][0-9]{0,9})(\.(0|[1-9][0-9]{0,9})){2}\z"),
                "Invalid digest or version.");
        string parent = Path.GetDirectoryName(destination);
        CheckParents(parent);
        CheckParents(Path.GetDirectoryName(zip));
        Require(!Directory.Exists(destination) && !File.Exists(destination), "Destination already exists.");
        Require((File.GetAttributes(zip) & FileAttributes.ReparsePoint) == 0, "Linked ZIP file.");
        using (var source = new FileStream(zip, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Require(source.Length > 0 && source.Length <= MaxDownload, "Invalid ZIP size.");
            VerifyDigest(source, args[1]);
            string stage = Path.Combine(parent, ".hexshift-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                using (var archive = new ZipArchive(source, ZipArchiveMode.Read, true, Utf8))
                    Unpack(archive, stage, version);
                CheckParents(parent);
                Directory.Move(stage, destination);
            }
            catch
            {
                // The directory is private to this run. Never delete the requested destination.
                if (Directory.Exists(stage)) Directory.Delete(stage, true);
                throw;
            }
        }
    }

    static int Main(string[] args)
    {
        try
        {
            if (args.Length > 0 && args[0] == "--verify-setup") VerifySetup(args);
            else Stage(args);
            return 0;
        }
        catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
