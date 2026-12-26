using System;
using System.Collections.Generic;
using System.Threading;
using HEXSHIFT.Engine.Slotbound;

// Synthetic game objects only. This suite never looks up the installed game or user profile.
sealed class CampaignFixture : ISlotData
{
    readonly byte[] data = new byte[256 * 1024];
    readonly Dictionary<string, long> strings = new Dictionary<string, long>();
    readonly Dictionary<long, Dictionary<string, long>> entries = new Dictionary<long, Dictionary<string, long>>();
    int end = 65536;
    public long root, field, ui, scroll, spin, slot, report, weights, rules, player, enemy, shop, options, wallet, walletBalance;
    public int writes, optOuts;
    public bool reject, disposed, loading;
    public long unavailable;
    public int shortReads;
    public string unconfirmed;
    public readonly List<string> log = new List<string>();

    long Allocate(int n)
    {
        int start = end;
        end = (end + n + 7) & ~7;
        return start;
    }
    void Put(long p, byte[] bytes) { Array.Copy(bytes, 0, data, p, bytes.Length); }
    void Put(long p, ulong bits) { Put(p, BitConverter.GetBytes(bits)); }
    static ulong Object(int tag, long address) { return (~(ulong)tag << 47) | (ulong)address; }
    public static ulong TableRef(long address) { return Object(11, address); }
    public static ulong Numeric(double value) { return (ulong)BitConverter.DoubleToInt64Bits(value); }
    public static ulong Flag(bool value) { return Object(value ? 2 : 1, (long)SlotField.Mask); }
    public static ulong Integer(int value) { return Object(13, (uint)value); }

    ulong Text(string s)
    {
        long at;
        if (!strings.TryGetValue(s, out at))
        {
            at = Allocate(32 + s.Length);
            data[at + 9] = 4;
            Put(at + 20, BitConverter.GetBytes(s.Length));
            Put(at + 24, System.Text.Encoding.ASCII.GetBytes(s));
            strings.Add(s, at);
        }
        return Object(4, at);
    }

    public long Table(int count)
    {
        long tab = Allocate(64);
        data[tab + 9] = 11;
        long slots = Allocate(24 * count);
        Put(tab + 40, (ulong)slots);
        Put(tab + 52, BitConverter.GetBytes(count - 1));
        entries.Add(tab, new Dictionary<string, long>());
        return tab;
    }

    public long Entry(long tab, string name)
    {
        long at;
        var fields = entries[tab];
        if (fields.TryGetValue(name, out at)) return at;
        int limit = BitConverter.ToInt32(data, (int)tab + 52) + 1;
        if (fields.Count >= limit) throw new InvalidOperationException(name);
        at = BitConverter.ToInt64(data, (int)tab + 40) + 24 * fields.Count;
        Put(at + 8, Text(name));
        fields.Add(name, at);
        return at;
    }

    public void Set(long tab, string name, ulong raw) { Put(Entry(tab, name), raw); }
    public void Number(long tab, string name, double number) { Set(tab, name, Numeric(number)); }
    public void Bool(long tab, string name, bool value) { Set(tab, name, Flag(value)); }
    public void Word(long tab, string name, string value) { Set(tab, name, Text(value)); }
    public void Link(long tab, string name, long other) { Set(tab, name, TableRef(other)); }
    public void Obsolete(long tab, string name) { Put(Entry(tab, name) + 8, Text("retired")); }
    public ulong Bits(long tab, string key) { return BitConverter.ToUInt64(data, (int)Entry(tab, key)); }
    public double Value(long tab, string key) { return BitConverter.ToDouble(data, (int)Entry(tab, key)); }

    long Box(ulong raw)
    {
        long cell = Allocate(48);
        data[cell + 9] = 5;
        data[cell + 10] = 1;
        Put(cell + 16, raw);
        Put(cell + 32, (ulong)(cell + 16));
        return cell;
    }

    ulong Ref(int index, long value, int other, long second)
    {
        long fn = Allocate(40 + 8 * (1 + Math.Max(index, other)));
        data[fn + 9] = 8;
        if (index >= 0)
        {
            data[fn + 11] = (byte)(1 + Math.Max(index, other));
            Put(fn + 40 + 8 * index, (ulong)value);
            if (other >= 0) Put(fn + 40 + 8 * other, (ulong)second);
        }
        return Object(8, fn);
    }

    ulong Ref(int index, long value) { return Ref(index, value, -1, 0); }
    public void SplitWallet() { Set(wallet, "spendOriginite", Ref(0, Box(Numeric(90)))); }

    public void Combat(bool live)
    {
        Word(root, "phase", live ? "battle" : "spin");
        Word(field, "mode", live ? "battle" : "spin");
    }

    long ListOf(long unit)
    {
        long table = Table(1), array = Allocate(24);
        Put(table + 16, (ulong)array);
        Put(table + 48, BitConverter.GetBytes(3));
        Put(array + 8, TableRef(unit));
        return table;
    }

    public CampaignFixture(bool ranked = true, bool split = false, bool board = true)
    {
        root = Table(1024);
        field = Table(64);
        ui = Table(32);
        slot = Table(16);
        shop = Table(8);
        spin = Table(4);
        scroll = Table(8);
        long campaign = Table(4);
        report = Table(8);
        rules = Table(8);
        weights = Table(8);
        player = Table(16);
        enemy = Table(16);
        Link(root, "battlefield", field);
        Link(root, "slot", slot);
        Link(root, "scrollIntroAnim", scroll);
        Number(scroll, "spinCountdown", 4);
        Bool(scroll, "countdownModalPending", false);
        Link(slot, "spin", spin);
        Bool(slot, "forceWinOnce", false);
        Bool(spin, "active", false);
        Link(field, "ui", ui);
        Link(ui, "itemShop", shop);
        Number(shop, "rerollCost", 6);
        Number(ui, "_itemRerollCost", 6);
        Number(ui, "_coreSelectRerollCost", 2);
        Bool(ui, "_freeRerollPending", false);
        Number(ui, "_nudgeUsedSpinIndex", 2);
        Number(ui, "_nudgeUsedWaveId", 1);
        Number(ui, "_nudgeUsedSpinWaveId", 1);
        Number(ui, "_nudgeBonusCount", 0);
        Link(field, "campaignRun", campaign);
        Link(campaign, "report", report);
        Word(report, "mode", "campaign");
        Word(report, "runId", Guid.NewGuid().ToString("N"));
        foreach (var name in new[]{"sandboxMode","gameClear","gameOver"}) Bool(field, name, false);
        foreach (var name in new[]{"jungsu","spinCount","coreSelectionsMade","coreFreeRerollsRemaining","freeSpinCredits","spinsInWave"})
            Number(root, name, 0);
        Number(root, "coins", 550);
        Number(root, "CurrentStage", 1);
        Number(root, "spinCost", 100);
        Number(root, "spinsLeft", 6);
        Number(field, "waveId", 1);
        Number(field, "difficulty", 1);
        Number(field, "baseHP", 6);
        Number(field, "baseDamageBuffer", 0);
        Number(field, "battleFastForwardLevel", 2);
        Bool(field, "battleFastForward", true);
        Combat(false);
        Link(field, "allies", ListOf(player));
        Link(field, "enemies", ListOf(enemy));
        Number(player, "hp", 75);
        Number(player, "maxhp", 100);
        Bool(player, "invuln", false);
        Number(enemy, "hp", 500);
        Number(enemy, "maxhp", 500);
        Number(rules, "forceWinProb", 0);
        Number(rules, "winSuppressProb", .3);
        Link(rules, "winTiers", Table(2));
        Link(rules, "symbolWeights", weights);
        string[] names = { "W", "M", "A", "S", "D", "H" };
        double[] values = { .2, .15, .2, .2, .1, .15 };
        for (int i = 0; i < names.Length; i++) Number(weights, names[i], values[i]);
        long config = Table(8);
        Link(config, "economy", Table(4));
        Link(config, "hiddenLuck", Table(4));
        Link(config, "slot", rules);
        Set(slot, "startSpin", Ref(2, Box(Ref(0, Box(TableRef(config))))));
        Set(field, "beginBattle", Ref(6, Box(Ref(2, Box(TableRef(config))))));
        wallet = Table(8);
        walletBalance = Box(Numeric(36));
        foreach (var name in new[]{"getOriginiteAmount","setOriginiteAmount","addOriginite","spendOriginite"})
            Set(wallet, name, Ref(0, walletBalance));
        Set(root, "__slotSettingsLeaveControlsPage", Ref(0, Box(Ref(3, Box(TableRef(wallet))))));
        options = Table(16);
        Link(options, "queue", Table(4));
        Link(options, "tries", Table(2));
        Bool(options, "enabled", ranked);
        if (board) AddBoard(split);
    }

    public void AddBoard(bool split)
    {
        long board = Table(64);
        long closure = Box(TableRef(options));
        Set(board, "enabled", Ref(0, closure));
        Set(board, "submit", Ref(4, Box(TableRef(board)), 6, split ? Box(TableRef(Table(8))) : closure));
        foreach (var k in new[] { "_setStatus", "invalidate", "status", "boardName" })
            Set(board, k, Ref(-1, 0));
        Number(board, "MAX_OUTBOX", 40);
    }

    public SlotCampaign Open() { return new SlotCampaign(this, CancellationToken.None, CampaignTests.Storage); }

    public bool Read(long p, byte[] bytes, int n)
    {
        if (disposed || p < 65536 || p + n > data.Length || bytes.Length < n) return false;
        if (p == unavailable && shortReads > 0) { shortReads--; return false; }
        Array.Copy(data, p, bytes, 0, n);
        return true;
    }
    public void Visit(CancellationToken cancel, Action<long, byte[], int> inspect)
    {
        cancel.ThrowIfCancellationRequested();
        if (loading) return;
        inspect(0, data, end + 100);
    }

    public bool Commit(SlotField f, ulong value)
    {
        if (disposed || reject || BitConverter.ToUInt64(data, (int)f.Address) != f.Raw) return false;
        if (f.Nodes != 0 && BitConverter.ToUInt64(data, (int)f.Address + 8) != f.Key) return false;
        if (f.Name == "enabled")
        {
            if (value != Flag(false)) throw new InvalidOperationException("May never opt in");
            optOuts++;
        }
        else if (Bits(options, "enabled") != Flag(false))
            throw new InvalidOperationException("Unprotected write: " + f.Name);
        writes++;
        log.Add(f.Name);
        if (unconfirmed != f.Name) Put(f.Address, value);
        return true;
    }
    public void Dispose() { disposed = true; }
}
