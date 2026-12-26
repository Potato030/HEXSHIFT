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
            var key = b.Vk >= 96 && b.Vk <= 105 ? "Num " + (b.Vk - 96) :
                b.Vk == 110 ? "Num ." : b.Vk == 107 ? "Num +" : b.Vk == 109 ? "Num −" : ((Keys)b.Vk).ToString();
            return ((b.Mod & 4) != 0 ? "Shift + " : "") + ((b.Mod & 2) != 0 ? "Ctrl + " : "") + ((b.Mod & 1) != 0 ? "Alt + " : "") + key;
        }

        string BindingKey(Feature feature)
        {
            return catalog.games[feature.game].legacyKey != null ? feature.id : feature.game + ":" + feature.id;
        }

        IEnumerable<string> BindingSlots(Feature feature)
        {
            string key = BindingKey(feature);
            yield return key;
            if (feature.decreaseKey > 0)
                yield return key + ":decrease";
        }

        bool Bound(string id, int vk, int mod, string except)
        {
            foreach (string key in features.Where(f => f.game == id).SelectMany(BindingSlots))
            {
                Binding binding;
                if (key != except && settings.Keys.TryGetValue(key, out binding) && binding.Vk == vk && binding.Mod == mod)
                    return true;
            }

            return false;
        }

        void InstallDefaults(string id)
        {
            foreach (var row in features.Where(f => f.game == id && f.defaultKey > 0))
            {
                foreach (string key in BindingSlots(row))
                {
                    var decrease = key != BindingKey(row);
                    int vk = decrease ? row.decreaseKey : row.defaultKey;
                    int mod = decrease ? row.decreaseMod : row.defaultMod;
                    if (!settings.Keys.ContainsKey(key) && !Bound(id, vk, mod, key))
                        settings.Keys[key] = new Binding { Key = row.id, Vk = vk, Mod = mod };
                }
            }
        }

        void SetHotkey(Feature f, Dictionary<string, object> p)
        {
            if (!SupportsTraining || f.mode == "pending")
                throw new InvalidOperationException("이 게임은 단축키를 지원하지 않습니다.");
            int vk = (int)Num(p, "vk"), mod = p.ContainsKey("mod") ? (int)Num(p, "mod") : 0;
            if (vk < 0 || vk > 255 || mod < 0 || mod > 7)
                throw new ArgumentOutOfRangeException("hotkey");
            if (p.ContainsKey("decrease") && !(p["decrease"] is bool))
                throw new ArgumentException("잘못된 단축키 방향입니다.");
            bool decrease = Bool(p, "decrease");
            if (decrease && f.decreaseKey == 0)
                throw new ArgumentException("감소 단축키가 없는 기능입니다.");
            string key = BindingKey(f) + (decrease ? ":decrease" : "");
            if (vk == 0)
                settings.Keys.Remove(key);
            else
            {
                if (vk < 96 && mod == 0)
                    throw new ArgumentException("문자 키에는 Ctrl, Alt 또는 Shift를 함께 지정하세요.");
                if (Bound(game, vk, mod, key))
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

            int digits = 0, id = 1;
            var active = new List<Binding>();
            foreach (var f in features.Where(x => x.game == game))
            {
                if (!Ready(f)) continue;
                foreach (string key in BindingSlots(f))
                {
                    Binding b;
                    if (!settings.Keys.TryGetValue(key, out b) || b.Key != f.id) continue;
                    active.Add(b);
                    if ((b.Mod & 4) != 0 && b.Vk >= 96 && b.Vk <= 105)
                        digits |= 1 << (b.Vk - 96);
                }
            }

            if (registered.Values.SequenceEqual(active)) return;
            if (registered.Count != 0) UnregisterKeys();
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
                if (f.decreaseKey == 0)
                    await Apply(f, null);
                else
                {
                    Binding binding, lower;
                    if (!registered.TryGetValue(id, out binding)) return;
                    bool down = settings.Keys.TryGetValue(BindingKey(f) + ":decrease", out lower) && binding == lower;
                    decimal previous = f.value;
                    f.value = StepValue(f, Active.Current(f), down);
                    try { await Apply(f, null, down); }
                    catch { f.value = previous; throw; }
                }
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

        internal static decimal StepValue(Feature feature, decimal? current, bool down)
        {
            decimal next = (current ?? feature.value) + (down ? -feature.step : feature.step);
            return Math.Max(feature.min, Math.Min(feature.max, next));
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
