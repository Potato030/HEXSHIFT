using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;

namespace HEXSHIFT.Engine.Victoria3
{
    // Involvement targets are exposed by the country GUI for each named
    // strategic region. Read only land-region identifiers from this install.
    static class VictoriaRegions
    {
        static readonly Regex Region = new Regex(@"\A(region_[a-z0-9_]{1,60})\s*=\s*\{\s*(?:#.*)?\z",
            RegexOptions.CultureInvariant);

        internal static string[] ForGame(Process process, string path)
        {
            try { path = process.MainModule.FileName; }
            catch (Win32Exception) { } // Use the configured game path when access is limited.
            return Read(path);
        }

        internal static string[] Read(string executable)
        {
            var regions = new SortedSet<string>(StringComparer.Ordinal);
            if (String.IsNullOrEmpty(executable)) return new string[0];
            try
            {
                string folder = Path.GetDirectoryName(Path.GetFullPath(executable));
                if (!String.Equals(Path.GetFileName(executable), "victoria3.exe", StringComparison.OrdinalIgnoreCase)
                    || !String.Equals(Path.GetFileName(folder), "binaries", StringComparison.OrdinalIgnoreCase))
                    return new string[0];
                string directory = Path.Combine(Path.GetDirectoryName(folder), "game", "common", "strategic_regions");
                foreach (string file in Directory.EnumerateFiles(directory, "*.txt"))
                {
                    if (String.Equals(Path.GetFileName(file), "water_strategic_regions.txt", StringComparison.OrdinalIgnoreCase))
                        continue;
                    foreach (string line in File.ReadLines(file))
                    {
                        var match = Region.Match(line);
                        if (match.Success) regions.Add(match.Groups[1].Value);
                        if (regions.Count > 128) return new string[0];
                    }
                }
            }
            catch (IOException) { return new string[0]; }
            catch (UnauthorizedAccessException) { return new string[0]; }
            return new List<string>(regions).ToArray();
        }
    }
}
