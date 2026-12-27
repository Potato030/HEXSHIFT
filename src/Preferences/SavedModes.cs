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
        static bool Persistent(Feature f)
        {
            // A temporary build restriction must not discard saved settings.
            return f.mode == "external" && (f.kind == "modifier" || f.kind == "toggle");
        }

        static bool CanSaveMode(Feature f)
        {
            // Saved modes contain only a scalar. Even index zero may refer to a
            // different place after reconnecting. Preserve older values on disk.
            return Persistent(f) && !(f.kind == "modifier" && f.targets != null);
        }

        void RememberEffect(Feature f)
        {
            var saved = settings.SavedModes[f.game];
            if (!Active.Enabled(f))
                saved.Remove(f.id);
            else
                saved[f.id] = Active.AppliedValue(f);
        }

        void SetModeSave(Dictionary<string, object> p)
        {
            RequireIdle();
            if (Str(p, "game") != game || !p.ContainsKey("enabled") || !(p["enabled"] is bool) || !features.Any(item => item.game == game && CanSaveMode(item) && Active.Hold(item.id) == null))
                throw new ArgumentException("지속 기능을 지원하는 게임에서만 저장할 수 있습니다.");
            if (!Bool(p, "enabled"))
                settings.SavedModes.Remove(game);
            else if (!settings.SavedModes.ContainsKey(game))
            {
                settings.SavedModes[game] = new Dictionary<string, decimal>();
                foreach (var effect in features.Where(item => item.game == game && CanSaveMode(item) && Active.Enabled(item)))
                    RememberEffect(effect);
            }

            Save();
        }

        async Task RestoreSavedMode(Feature f, Dictionary<string, object> p)
        {
            RequireIdle();
            Dictionary<string, decimal> saved;
            decimal value;
            if (!CanSaveMode(f))
                throw new InvalidOperationException(Persistent(f) ? "대상을 선택하는 보정은 직접 켜세요." : "저장할 수 있는 지속 기능을 선택하세요.");
            if (Str(p, "game") != game || !settings.Offline || !Ready(f) || Active.Enabled(f) || !settings.SavedModes.TryGetValue(game, out saved) || !saved.TryGetValue(f.id, out value) || value < f.min || value > f.max || Str(p, "country") != Active.Country || selected == null || Num(p, "processId") != selected.Id)
                throw new InvalidOperationException("현재 연결과 저장된 지속 기능을 확인하세요.");
            await ApplyModeValue(f, value);
        }

        // Editing a running modifier must never turn it back on after a disconnect,
        // a hotkey toggle, an ownership change or a change of the selected target.
        async Task AdjustEnabled(Feature f, Dictionary<string, object> p)
        {
            RequireIdle();
            decimal value = Num(p, "value");
            ValidateValue(f, value);
            if (f.kind != "modifier" || !Bool(p, "enabled") || Str(p, "game") != game ||
                !Ready(f) || !Active.Enabled(f) || selected == null || selected.Id != Num(p, "processId") ||
                !p.ContainsKey("country") || Str(p, "country") != (Active.Country ?? "") ||
                f.targetIndex != Num(p, "targetIndex"))
                throw new InvalidOperationException("현재 연결과 적용 대상을 확인하세요.");
            if (value == f.value) return;
            await ApplyModeValue(f, value);
        }

        async Task ApplyModeValue(Feature f, decimal value)
        {
            decimal previous = f.value;
            f.value = value;
            try
            {
                await Apply(f, true);
            }
            catch
            {
                f.value = previous;
                throw;
            }
            settings.Values[f.game + ":" + f.id] = value;
            Save();
        }

        async Task Apply(Feature f, bool? enabled, bool? decrease = null)
        {
            var module = Active;
            if (f.game != game || !SupportsTraining)
                throw new InvalidOperationException("이 게임은 연결 준비 중입니다.");
            // A module can always accept cancellation, even during a pending operation.
            if (!(enabled == false && module.Connected && module.TryStop(f)))
            {
                if (fixture)
                    throw new InvalidOperationException("테스트 모드에서는 기능을 실행하지 않습니다.");
                RequireIdle();
                RefreshProcess();
                string hold = module.Hold(f.id);
                if (hold != null)
                    throw new InvalidOperationException(hold);
                if (module != Active || !Ready(f) || selected == null || selected.HasExited || shuttingDown || (enabled == null && !HotkeysAllowed()))
                    throw new InvalidOperationException("게임에 먼저 연결하세요.");
                if (decrease.HasValue) await module.ApplyStep(f, decrease.Value);
                else await module.Apply(f, enabled);
            }

            if (module.Connected && module == Active && game == f.game && CanSaveMode(f) && settings.SavedModes.ContainsKey(game))
            {
                RememberEffect(f);
                try
                {
                    Save();
                }
                catch (Exception)
                {
                    Notice("모드 저장 실패", "게임에는 반영했지만 로컬 설정을 저장하지 못했습니다.", true);
                }
            }
        }
    }
}
