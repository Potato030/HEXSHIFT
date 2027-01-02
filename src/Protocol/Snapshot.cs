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
        bool Ready(Feature f)
        {
            return !fixture && !scanning && !draining && settings.Offline && SupportsTraining && f.game == game && f.mode == "external" && Active.Connected && Active.Ready(f);
        }

        object DescribeBinding(string key)
        {
            Binding binding;
            return settings.Keys.TryGetValue(key, out binding)
                ? new { vk = binding.Vk, mod = binding.Mod, label = KeyLabel(binding) }
                : null;
        }

        object Describe(Feature f)
        {
            var module = catalog.Modules[f.game];
            var hold = module.Hold(f.id);
            bool ready = Ready(f);
            bool enabled = f.game == game && module.Enabled(f);
            var hotkey = module.Spec.kind == "trainer" ? DescribeBinding(BindingKey(f)) : null;
            return new
            {
                f.id,
                f.label,
                f.group,
                f.game,
                f.kind,
                f.mode,
                f.unitLabel,
                f.targets,
                f.targetIndex,
                warning = module.Warning(f),
                canStopBusy = module.CanStopBusy(f),
                status = hold != null ? "experimental-validation-hold" : f.status,
                f.step,
                f.min,
                f.max,
                f.value,
                f.unitScale,
                enabled,
                appliedValue = enabled && CanSaveMode(f) && hold == null ? (decimal?)module.AppliedValue(f) : null,
                ready,
                unavailableReason = !ready && f.game == game && module.Connected
                    ? hold ?? module.UnavailableReason(f) : null,
                current = f.game == game ? module.Current(f) : null,
                hotkey,
                stepKeys = f.decreaseKey > 0,
                decreaseHotkey = f.decreaseKey > 0 ? DescribeBinding(BindingKey(f) + ":decrease") : null,
                pinned = settings.Pins.Contains(f.game + ":" + f.id),
                hint = module.Hint(f)
            };
        }

        Dictionary<string, object> Snapshot()
        {
            return new Dictionary<string, object>
            {
                { "game", game },
                { "settingsWarning", settingsFile.Warning },
                { "settingsReadOnly", settingsFile.Blocked },
                { "buildProfile", Active.ProfileSummary },
                { "connected", Active.Connected && !scanning && !draining },
                { "busy", busy || draining },
                { "scanning", scanning || recovery != null },
                { "resuming", recovery != null },
                { "canRetryLink", Active.Connected && !scanning && !draining && !busy && Active.CanRetryLink },
                { "processRunning", selected != null },
                { "processId", selected == null ? 0 : selected.Id },
                { "country", Active.Country },
                { "status", status },
                { "message", message },
                { "offline", settings.Offline },
                { "settings", new
                {
                    savedModes = settings.SavedModes.ContainsKey(game) ? settings.SavedModes[game] : null,
                    sound = settings.Sound,
                    toasts = settings.Toasts,
                    hotkeys = settings.Hotkeys,
                    gameHotkeys = !settings.MutedHotkeys.Contains(game),
                    pins = settings.Pins,
                    paths = catalog.games.ToDictionary(pair => pair.Key, pair => settings.PathFor(pair.Key, pair.Value)),
                    eu5Path = settings.Eu5,
                    eu4Path = settings.Eu4,
                    eldenPath = settings.Elden
                } },
                { "features", features.Select(Describe).ToArray() }
            };
        }
    }
}
