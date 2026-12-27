using System;
using System.Collections.Generic;
using System.Linq;
using HEXSHIFT.Engine;

static class HotkeyRegistryTests
{
    static void Expect(bool ok, string label) { if (!ok) throw new Exception(label); }
    static void Main()
    {
        var a = new Binding { Key = "a", Vk = 112 };
        var b = new Binding { Key = "b", Vk = 113 };
        var padKey = new Binding { Key = "c", Vk = 97, Mod = 4 };
        var desired = new List<Binding> { a, b, padKey };
        var keys = new HotkeyRegistry();
        var held = new HeldHotkey();
        var pad = new PadChords();
        bool clash = true, padAvailable = true;
        int normal = 0, attempts = 0, unregister = 0, changes = 0;
        Func<int, bool> setPad = digits => {
            changes++;
            if (!padAvailable) return false;
            if (digits == 0) pad.Reset(0, 0);
            else pad.UpdateDigits(digits);
            return true;
        };
        Action<int> remove = id => unregister++;
        Func<long, List<Binding>> sync = now => keys.Sync(desired, now, held, setPad, (id, binding) => {
            if (binding == b) { attempts++; return !clash; }
            normal++;
            return true;
        }, remove);
        Expect(sync(0).SequenceEqual(new[] { b }), "announce only the conflict");
        int idA = keys.Active.Single(pair => pair.Value == a).Key;
        held.Press(idA, true, 0);
        Expect(pad.Update(79, 0, 97) == 97, "first keydown");
        for (int i = 1; i <= 6; i++) Expect(sync(i * 750).Count == 0, "no repeated notifications");
        Expect(normal == 1 && attempts == 1 && changes == 1 && unregister == 0, "do not churn working keys");
        Expect(held.Id == idA && pad.Update(79, 0, 97) == 0, "do not retrigger a held key");
        Expect(sync(5250).Count == 0 && attempts == 2, "only failure retried");
        clash = false;
        sync(10500);
        Expect(keys.Active.Count == 3 && normal == 1 && attempts == 3 && held.Id == idA, "auto recovery");
        desired.Add(new Binding { Key = "d", Vk = 98, Mod = 4 });
        sync(11000);
        Expect(pad.Held(97) && pad.Update(79, 0, 97) == 0, "another digit does not release first");
        desired.Remove(a);
        sync(11500);
        Expect(unregister == 1 && held.Id == 0, "remove just the released shortcut");
        keys.Clear(held, setPad, remove);
        Expect(unregister == 2 && !pad.Held(97) && keys.Active.Count == 0, "release on focus loss");
        padAvailable = false;
        Expect(sync(12000).Count == 2 && keys.Active.Count == 1, "pad failure isolated");
        int stable = changes;
        Expect(sync(12750).Count == 0 && changes == stable, "back off pad registration");
        padAvailable = true;
        sync(17250);
        Expect(keys.Active.Count == 3 && attempts == 4, "pad recovery leaves other keys alone");
        Console.WriteLine("Shortcut conflicts, backoff, recovery, focus and held key checks passed.");
    }
}
