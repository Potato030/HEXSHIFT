using System;
using System.Collections.Generic;
using System.Linq;

namespace HEXSHIFT.Engine
{
    public class Binding
    {
        public string Key;
        public int Mod, Vk;
    }

    // Settings replace a Binding when a shortcut is edited. Keep unchanged
    // bindings and their Windows IDs alive while a different key is busy.
    sealed class HotkeyRegistry
    {
        const long RetryDelay = 5000;
        internal readonly Dictionary<int, Binding> Active = new Dictionary<int, Binding>();
        readonly Dictionary<Binding, long> failed = new Dictionary<Binding, long>();
        readonly HashSet<Binding> warned = new HashSet<Binding>();
        int digits, requestedDigits, lastId;
        long nextPadAttempt;

        static bool UsesPad(Binding binding, int mask)
        {
            return binding.Vk >= 96 && binding.Vk <= 105 && (mask & (1 << (binding.Vk - 96))) != 0;
        }

        internal List<Binding> Sync(IList<Binding> desired, long now, HeldHotkey held,
            Func<int, bool> setPad, Func<int, Binding, bool> register, Action<int> unregister)
        {
            int mask = 0;
            foreach (var b in desired)
                if (b.Vk >= 96 && b.Vk <= 105 && (b.Mod & 4) != 0) mask |= 1 << (b.Vk - 96);

            var pending = new HashSet<Binding>(desired);
            warned.RemoveWhere(b => !pending.Contains(b));
            foreach (var b in failed.Keys.Where(b => !pending.Contains(b)).ToArray()) failed.Remove(b);
            foreach (var entry in Active.ToArray())
            {
                var b = entry.Value;
                bool raw = UsesPad(b, digits);
                if (pending.Remove(b) && raw == UsesPad(b, mask)) continue;
                if (!raw) unregister(entry.Key);
                if (held.Id == entry.Key) held.Stop();
                Active.Remove(entry.Key);
                if (desired.Contains(b)) pending.Add(b);
            }

            if (mask != digits && (mask != requestedDigits || now >= nextPadAttempt))
            {
                requestedDigits = mask;
                bool ok = setPad(mask);
                digits = ok ? mask : 0;
                nextPadAttempt = now + RetryDelay;
            }

            var conflicts = new List<Binding>();
            foreach (var b in desired)
            {
                if (!pending.Remove(b)) continue;
                bool raw = UsesPad(b, mask);
                long due;
                if (!raw && failed.TryGetValue(b, out due) && now < due) continue;
                do { lastId = lastId % 0xbfff + 1; } while (Active.ContainsKey(lastId));
                if (raw ? UsesPad(b, digits) : register(lastId, b))
                {
                    Active.Add(lastId, b);
                    failed.Remove(b);
                    warned.Remove(b);
                }
                else
                {
                    failed[b] = now + RetryDelay;
                    if (warned.Add(b)) conflicts.Add(b);
                }
            }
            return conflicts;
        }

        internal void Clear(HeldHotkey held, Func<int, bool> setPad, Action<int> unregister)
        {
            held.Stop();
            foreach (var entry in Active)
                if (!UsesPad(entry.Value, digits)) unregister(entry.Key);
            Active.Clear();
            failed.Clear();
            if (digits != 0) setPad(0);
            digits = requestedDigits = 0;
            nextPadAttempt = 0;
            // Focus changes allow an immediate retry without repeating notices.
        }
    }
}
