using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace HEXSHIFT.Engine
{
    sealed partial class EngineHost
    {
        Settings settings;
        void LoadSettings()
        {
            try
            {
                settings = json.Deserialize<Settings>(File.ReadAllText(Path.Combine(data, "settings.json")));
            }
            catch
            {
                settings = new Settings();
            }

            if (settings == null)
                settings = new Settings();
            if (settings.Values == null)
                settings.Values = new Dictionary<string, decimal>();
            if (settings.Keys == null)
                settings.Keys = new Dictionary<string, Binding>();
            if (settings.Pins == null)
                settings.Pins = new List<string>();
            if (settings.SavedModes == null)
                settings.SavedModes = new Dictionary<string, Dictionary<string, decimal>>();
            if (settings.MutedHotkeys == null)
                settings.MutedHotkeys = new List<string>();
            if (settings.Paths == null)
                settings.Paths = new Dictionary<string, string>();
            if (settings.InitializedGames == null)
                settings.InitializedGames = new List<string>();
            var fresh = !File.Exists(Path.Combine(data, "settings.json"));
            foreach (var entry in catalog.games)
            {
                foreach (var retired in catalog.Modules[entry.Key].RetiredFeatureIds)
                {
                    string key = entry.Key + ":" + retired;
                    string binding = entry.Value.legacyKey == null ? key : retired;
                    settings.Keys.Remove(binding);
                    settings.Keys.Remove(binding + ":decrease");
                    settings.Pins.RemoveAll(pin => pin == key);
                    settings.Values.Remove(key);
                }

                if (entry.Value.kind != "trainer" || !settings.NeedsDefaults(entry.Key, entry.Value, fresh))
                    continue;
                InstallDefaults(entry.Key);
                if (entry.Value.legacyKey == null)
                    settings.InitializedGames.Add(entry.Key);
            }

            settings.Eu4OfficerDefaults = true;
            foreach (var mode in settings.SavedModes.ToArray())
            {
                if (mode.Value == null || !features.Any(f => f.game == mode.Key && Persistent(f)))
                {
                    settings.SavedModes.Remove(mode.Key);
                    continue;
                }

                foreach (var saved in mode.Value.ToArray())
                {
                    if (!features.Any(f => f.game == mode.Key && f.id == saved.Key && Persistent(f) && saved.Value >= f.min && saved.Value <= f.max))
                        mode.Value.Remove(saved.Key);
                }
            }

            foreach (var f in features)
            {
                decimal value;
                if (settings.Values.TryGetValue(f.game + ":" + f.id, out value) && value >= f.min && value <= f.max)
                    f.value = value;
            }
        }

        void Save()
        {
            string file = Path.Combine(data, "settings.json"), temp = file + ".tmp";
            File.WriteAllText(temp, json.Serialize(settings), new UTF8Encoding(false));
            if (File.Exists(file))
                File.Replace(temp, file, null);
            else
                File.Move(temp, file);
        }

        void ResetGameSettings(Dictionary<string, object> p)
        {
            RequireIdle();
            if (Str(p, "game") != game)
                throw new ArgumentException("현재 게임과 일치하지 않습니다.");
            if (Active.Connected)
                throw new InvalidOperationException("게임 연결을 해제한 후 초기화하세요.");
            var local = features.Where(item => item.game == game).ToArray();
            switch (Str(p, "section"))
            {
                case "pins":
                    settings.Pins.RemoveAll(key => key.StartsWith(game + ":", StringComparison.Ordinal));
                    break;
                case "hotkeys":
                    if (!SupportsTraining)
                        throw new InvalidOperationException("이 게임은 단축키를 지원하지 않습니다.");
                    UnregisterKeys();
                    foreach (var key in local.SelectMany(BindingSlots))
                        settings.Keys.Remove(key);
                    InstallDefaults(game);
                    break;
                case "values":
                    var defaults = json.Deserialize<List<Feature>>(File.ReadAllText(Path.Combine(root, "resources", "features.json"))).Where(item => item.game == game).ToDictionary(item => item.id, item => item.value);
                    if (settings.SavedModes.ContainsKey(game))
                        settings.SavedModes[game].Clear();
                    foreach (var item in local)
                    {
                        item.value = defaults[item.id];
                        settings.Values.Remove(game + ":" + item.id);
                    }

                    break;
                default:
                    throw new ArgumentException("초기화할 항목을 확인하세요.");
            }

            Save();
        }

        void SetValue(Feature feature, decimal value)
        {
            if ((Spec.integers && value != decimal.Truncate(value)) || value < feature.min || value > feature.max)
                throw new ArgumentOutOfRangeException("value", "입력 범위를 벗어났습니다.");
            feature.value = value;
            settings.Values[feature.game + ":" + feature.id] = value;
            Save();
        }

        async Task SetPreferences(Dictionary<string, object> p)
        {
            if (p.ContainsKey("offline") && !Bool(p, "offline"))
                await CancelAndDetach();
            settings.Sound = Bool(p, "sound", settings.Sound);
            settings.Toasts = Bool(p, "toasts", settings.Toasts);
            settings.Hotkeys = Bool(p, "hotkeys", settings.Hotkeys);
            settings.Offline = Bool(p, "offline", settings.Offline);
            UnregisterKeys();
            Save();
        }
    }
}
