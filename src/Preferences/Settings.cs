using System;
using System.Collections.Generic;

namespace HEXSHIFT.Engine
{
    public class Binding
    {
        public string Key;
        public int Mod, Vk;
    }

    public class Settings
    {
        public bool Eu4OfficerDefaults;
        public string Eu5 = "", Eu4 = "", Elden = "";
        public bool Sound = true, Toasts = true, Maximized = true, Hotkeys = true, Offline = true;
        public Dictionary<string, decimal> Values = new Dictionary<string, decimal>();
        public Dictionary<string, Dictionary<string, decimal>> SavedModes = new Dictionary<string, Dictionary<string, decimal>>();
        public List<string> MutedHotkeys = new List<string>();
        public Dictionary<string, Binding> Keys = new Dictionary<string, Binding>();
        public List<string> Pins = new List<string>();
        public Dictionary<string, string> Paths = new Dictionary<string, string>();
        public List<string> InitializedGames = new List<string>();
        public string PathFor(string game, GameSpec spec)
        {
            string path;
            switch (spec.legacyKey)
            {
                case "Eu5":
                    return Eu5;
                case "Eu4":
                    return Eu4;
                case "Elden":
                    return Elden;
                default:
                    return Paths.TryGetValue(game, out path) ? path : "";
            }
        }

        public void AssignPath(string game, GameSpec spec, string path)
        {
            switch (spec.legacyKey)
            {
                case "Eu5":
                    Eu5 = path;
                    break;
                case "Eu4":
                    Eu4 = path;
                    break;
                case "Elden":
                    Elden = path;
                    break;
                default:
                    Paths[game] = path;
                    break;
            }
        }

        public bool NeedsDefaults(string id, GameSpec spec, bool fresh)
        {
            if (spec.legacyKey == "Eu4")
                return !Eu4OfficerDefaults;
            return spec.legacyKey != null ? fresh : !InitializedGames.Contains(id);
        }
    }
}
