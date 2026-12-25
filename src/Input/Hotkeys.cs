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
        readonly HotkeyWindow keysWindow;
        readonly System.Windows.Forms.Timer holdTimer = new System.Windows.Forms.Timer
        {
            Interval = 25
        };
        readonly HeldHotkey heldKey = new HeldHotkey();
        readonly Stopwatch keyClock = Stopwatch.StartNew();
        readonly Dictionary<int, Binding> registered = new Dictionary<int, Binding>();
        [DllImport("user32.dll")]
        static extern bool RegisterHotKey(IntPtr handle, int id, uint mods, uint vk);
        [DllImport("user32.dll")]
        static extern bool UnregisterHotKey(IntPtr handle, int id);
        [DllImport("user32.dll")]
        static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
        string KeyLabel(Binding b)
        {
            return ((b.Mod & 4) != 0 ? "Shift + " : "") + ((b.Mod & 2) != 0 ? "Ctrl + " : "") + ((b.Mod & 1) != 0 ? "Alt + " : "") + (b.Vk >= 96 && b.Vk <= 105 ? "Num " + (b.Vk - 96) : ((Keys)b.Vk).ToString());
        }

        string BindingKey(Feature feature)
        {
            return catalog.games[feature.game].legacyKey != null ? feature.id : feature.game + ":" + feature.id;
        }

        bool Bound(string id, int vk, int mod, string except)
        {
            foreach (var feature in features.Where(f => f.game == id && f.id != except))
            {
                Binding binding;
                if (settings.Keys.TryGetValue(BindingKey(feature), out binding) && binding.Vk == vk && binding.Mod == mod)
                    return true;
            }

            return false;
        }

        void InstallDefaults(string id)
        {
            foreach (var row in features.Where(f => f.game == id && f.defaultKey > 0))
            {
                string key = BindingKey(row);
                if (!settings.Keys.ContainsKey(key) && !Bound(id, row.defaultKey, 0, row.id))
                    settings.Keys[key] = new Binding
                    {
                        Key = row.id,
                        Vk = row.defaultKey
                    };
            }
        }

        void SetHotkey(Feature f, Dictionary<string, object> p)
        {
            if (!SupportsTraining || f.mode == "pending")
                throw new InvalidOperationException("이 게임은 단축키를 지원하지 않습니다.");
            int vk = (int)Num(p, "vk"), mod = p.ContainsKey("mod") ? (int)Num(p, "mod") : 0;
            if (vk < 0 || vk > 255 || mod < 0 || mod > 7)
                throw new ArgumentOutOfRangeException("hotkey");
            string key = BindingKey(f);
            if (vk == 0)
                settings.Keys.Remove(key);
            else
            {
                if (vk < 96 && mod == 0)
                    throw new ArgumentException("문자 키에는 Ctrl, Alt 또는 Shift를 함께 지정하세요.");
                if (Bound(game, vk, mod, f.id))
                    throw new ArgumentException("이미 사용 중인 단축키입니다.");
                settings.Keys[key] = new Binding
                {
                    Key = f.id,
                    Vk = vk,
                    Mod = mod
                };
            }

            UnregisterKeys();
            Save();
        }

        bool HotkeysAllowed()
        {
            uint pid;
            GetWindowThreadProcessId(GetForegroundWindow(), out pid);
            return !fixture && !shuttingDown && settings.Hotkeys && !settings.MutedHotkeys.Contains(game) && settings.Offline && Active.Connected && !scanning && !draining && selected != null && pid == selected.Id;
        }

        static bool KeyDown(int vk)
        {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        bool BindingDown(Binding b)
        {
            if (pad.Handles(b.Vk))
                return pad.Held(b.Vk) && PadMods() == b.Mod && !KeyDown(91) && !KeyDown(92);
            int mods = (KeyDown(0x12) ? 1 : 0) | (KeyDown(0x11) ? 2 : 0) | (KeyDown(0x10) ? 4 : 0);
            return KeyDown(b.Vk) && mods == b.Mod && !KeyDown(0x5b) && !KeyDown(0x5c);
        }

        void RegisterKeys()
        {
            if (fixture)
                return;
            if (!HotkeysAllowed())
            {
                UnregisterKeys();
                return;
            }

            if (registered.Count != 0)
                return;
            int digits = 0, id = 1;
            var active = new List<Binding>();
            foreach (var f in features.Where(x => x.game == game))
            {
                Binding b;
                if (!Ready(f) || !settings.Keys.TryGetValue(BindingKey(f), out b) || b.Key != f.id)
                    continue;
                active.Add(b);
                if ((b.Mod & 4) != 0 && b.Vk >= 96 && b.Vk <= 105)
                    digits |= 1 << (b.Vk - 96);
            }

            if (!SetPad(digits))
                message = "Shift 숫자패드 입력을 등록하지 못했습니다.";
            foreach (var b in active)
            {
                if (pad.Handles(b.Vk) || RegisterHotKey(keysWindow.Handle, id, (uint)b.Mod | 0x4000, (uint)b.Vk))
                    registered[id] = b;
                id++;
            }
        }

        void UnregisterKeys()
        {
            heldKey.Stop();
            foreach (var entry in registered)
                if (!pad.Handles(entry.Value.Vk))
                    UnregisterHotKey(keysWindow.Handle, entry.Key);
            registered.Clear();
            SetPad(0);
        }

        async void OnHotkey(int id)
        {
            Binding b;
            if (!registered.TryGetValue(id, out b) || !HotkeysAllowed() || busy)
                return;
            var f = features.FirstOrDefault(x => x.game == game && x.id == b.Key);
            if (f == null || !Ready(f))
                return;
            heldKey.Press(id, Spec.repeat && HeldHotkey.CanRepeat(f.kind) && BindingDown(b), keyClock.ElapsedMilliseconds);
            await ApplyHotkey(f, id);
        }

        async Task ApplyHotkey(Feature f, int id)
        {
            try
            {
                await Apply(f, null);
            }
            catch (Exception e)
            {
                heldKey.Stop();
                Notice("적용 안 됨", e.Message, true);
            }
            finally
            {
                heldKey.Completed(id, keyClock.ElapsedMilliseconds);
            }

            EmitState();
        }

        async void OnHoldTick(object sender, EventArgs args)
        {
            int id = heldKey.Id;
            if (id == 0)
                return;
            Binding b;
            if (!registered.TryGetValue(id, out b))
            {
                heldKey.Stop();
                return;
            }

            var f = features.FirstOrDefault(x => x.game == game && x.id == b.Key);
            bool allowed = HotkeysAllowed() && f != null && Ready(f) && HeldHotkey.CanRepeat(f.kind);
            if (heldKey.Poll(keyClock.ElapsedMilliseconds, BindingDown(b), allowed, busy))
                await ApplyHotkey(f, id);
        }
    }
}
