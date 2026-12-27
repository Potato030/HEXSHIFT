using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace HEXSHIFT.Engine
{
    static class SteamLibraries
    {
        // One unavailable library must not prevent the other stores or the
        // engine itself from starting.
        internal static void Expand(HashSet<string> roots, Action<string> log)
        {
            foreach (string path in roots.ToArray())
            {
                try
                {
                    string vdf = Path.Combine(path, "steamapps", "libraryfolders.vdf");
                    if (!File.Exists(vdf)) continue;
                    foreach (Match match in Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\""))
                    {
                        string folder = match.Groups[1].Value.Replace("\\\\", "\\");
                        if (Path.IsPathRooted(folder)) roots.Add(folder);
                    }
                }
                catch (IOException error) { log("Steam library: " + error.Message); }
                catch (UnauthorizedAccessException error) { log("Steam library: " + error.Message); }
                catch (ArgumentException error) { log("Steam library: " + error.Message); }
            }
        }
    }
}
