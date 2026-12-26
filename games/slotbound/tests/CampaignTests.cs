using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using HEXSHIFT.Engine.Slotbound;

static class CampaignTests
{
    static int count;
    internal static readonly string Storage = Path.Combine(Path.GetTempPath(), "hexshift-slotbound-" + Guid.NewGuid().ToString("N"));
    const ulong Nil = ulong.MaxValue;

    static void Check(bool ok, string label)
    {
        if (!ok) throw new Exception("Slotbound: " + label);
        count++;
    }

    static void Reject<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { count++; return; }
        throw new Exception("Should reject " + label);
    }

    static void Privacy()
    {
        foreach (var m in new[] { new CampaignFixture(true, true), new CampaignFixture(true, false, false),
            new CampaignFixture { reject = true } })
        using (var game = m.Open())
        {
            Check(m.writes == 0, "connection is passive");
            Reject<InvalidOperationException>(() => game.Apply("coins", true, 700), "unconfirmed board");
            Reject<InvalidOperationException>(() => game.Apply("win", true, 1), "unconfirmed board toggle");
            Check(!game.Enabled("win") && m.writes == 0 && m.Value(m.root, "coins") == 550, "failure is closed");
        }
        var ambiguous = new CampaignFixture();
        ambiguous.AddBoard(false);
        using (var game = ambiguous.Open())
            Reject<InvalidOperationException>(() => game.Apply("coins", true, 5), "duplicate participation state");

        var active = new CampaignFixture();
        using (var game = active.Open())
        {
            game.Tick();
            Check(!game.LocalOnly && active.writes == 0, "no edit on attach");
            Reject<ArgumentOutOfRangeException>(() => game.Apply("coins", true, -1), "negative balance");
            Check(active.writes == 0, "no opt-out on rejected input");
            game.Apply("coins", true, 555);
            Check(game.LocalOnly && active.log.SequenceEqual(new[] { "enabled", "coins" }), "opt out first");
            active.Bool(active.options, "enabled", true);
            game.Tick();
            Check(active.optOuts == 2, "refresh rechecks participation");
        }
        Check(active.Bits(active.options, "enabled") == CampaignFixture.Flag(false), "disconnect stays private");
        var disabled = new CampaignFixture(false);
        using (var game = disabled.Open())
        {
            game.Apply("win", true, 0);
            Check(disabled.optOuts == 0, "already private");
        }
        Check(disabled.optOuts == 0, "never opt in");
    }

    static void FinishAndRetry()
    {
        var m = new CampaignFixture();
        long queue = m.Table(4), retries = m.Table(4);
        m.Link(m.options, "queue", queue);
        m.Link(m.options, "tries", retries);
        m.Number(queue, "previous", 17);
        m.Number(retries, "previous", 2);
        using (var game = m.Open())
        {
            game.Apply("spins", true, 1);
            m.Bool(m.field, "gameClear", true);
            m.Word(m.root, "phase", "result");
            game.Tick();
            Check(!game.Playing && game.LocalOnly && m.optOuts == 1, "result stays local");
            m.Word(m.root, "phase", "menu");
            game.Tick();
            Check(m.Bits(m.options, "enabled") == CampaignFixture.Flag(false), "menu stays local");
        }
        Check(m.Bits(m.options, "queue") == CampaignFixture.TableRef(queue) &&
              m.Bits(m.options, "tries") == CampaignFixture.TableRef(retries), "retain prior queue and retry tables");
        Check(m.Value(queue, "previous") == 17 && m.Value(retries, "previous") == 2 &&
              m.log.SequenceEqual(new[] { "enabled" }), "do not touch other scores");

        var interrupted = new CampaignFixture();
        using (var game = interrupted.Open())
        {
            game.Apply("spins", true, 1);
            interrupted.Number(interrupted.root, "spinsLeft", 1);
            interrupted.Bool(interrupted.options, "enabled", true);
            interrupted.reject = true;
            Reject<InvalidOperationException>(() => game.Tick(), "lost opt-out during an active effect");
            Check(interrupted.Value(interrupted.root, "spinsLeft") == 1, "stop before next refill");
        }
    }

    static void Resume()
    {
        const string first = "campaign-one", next = "campaign-two";
        var m = new CampaignFixture();
        m.Word(m.report, "runId", first);
        using (var game = m.Open())
        {
            game.Apply("spins", true, 1);
            m.Word(m.report, "runId", next);
            m.Number(m.root, "spinsLeft", 3);
            game.Tick();
            Check(game.MaxSpins == 3, "new run, new counters");
            game.Apply("spins", false, 0);
            game.Apply("coins", true, 650);
        }
        var file = Path.Combine(Storage, "slotbound-local-runs.txt");
        string[] lines = File.ReadAllLines(file);
        Check(lines.Count(h => h == LocalRuns.Fingerprint(first)) == 1 &&
              lines.Count(h => h == LocalRuns.Fingerprint(next)) == 1, "only one hash per assisted run");
        Check(lines.All(h => h.Length == 64 && !h.Contains("campaign")), "no raw run identifiers");
        var reloaded = new CampaignFixture();
        reloaded.Word(reloaded.report, "runId", first);
        using (var game = reloaded.Open())
            Check(game.LocalOnly && reloaded.log.SequenceEqual(new[] { "enabled" }), "reattach to a continued campaign");
        var atMenu = new CampaignFixture();
        atMenu.Word(atMenu.root, "phase", "menu");
        atMenu.Word(atMenu.report, "runId", next);
        using (var game = atMenu.Open())
        {
            Check(!game.LocalOnly && atMenu.writes == 0, "menu does not imply a resume");
            atMenu.Combat(false);
            game.Tick();
            Check(game.LocalOnly && atMenu.optOuts == 1 && atMenu.writes == 1, "resume from menu without toggles");
        }
        var invalid = new CampaignFixture();
        invalid.Set(invalid.report, "runId", Nil);
        using (var game = invalid.Open())
        {
            Reject<InvalidOperationException>(() => game.Apply("coins", true, 700), "unrecognized run");
            Check(invalid.writes == invalid.optOuts && invalid.Value(invalid.root, "coins") == 550, "unknown run untouched");
        }
        var unavailable = new CampaignFixture();
        using (var game = unavailable.Open())
        using (File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Reject<IOException>(() => game.Apply("spins", true, 1), "history is read-only");
            Check(!game.Enabled("spins") && unavailable.writes == unavailable.optOuts, "no edits on history failure");
        }
    }

    static void Inventory()
    {
        var m = new CampaignFixture();
        using (var game = m.Open())
        {
            foreach (var key in new[] { "coins", "jungsu", "originite" })
            {
                Check(game.Ready(key), key);
                var before = game.Current(key);
                game.Apply(key, true, 127);
                Check(game.Current(key) == 127 && !game.Enabled(key), key + " exact edit");
                game.Tick();
                game.Apply(key, true, before.Value);
                Check(game.Current(key) == before, key + " reset");
                Reject<ArgumentOutOfRangeException>(() => game.Apply(key, true, 1.1m), "fractional edit");
            }
            m.SplitWallet();
            game.Tick();
            Check(!game.Ready("originite"), "ambiguous wallet");
            Reject<InvalidOperationException>(() => game.Apply("originite", true, 5), "moved balance");
            m.Set(m.root, "coins", CampaignFixture.Integer(17));
            game.Apply("coins", true, 0);
            Check(game.Current("coins") == 0 && SlotField.Type(m.Bits(m.root, "coins")) == 13, "preserve integer tag");
        }
    }

    static void Spins()
    {
        var m = new CampaignFixture();
        using (var game = m.Open())
        {
            game.Apply("spins", true, 1);
            m.Number(m.root, "spinsLeft", 5);
            game.Tick();
            Check(m.Value(m.root, "spinsLeft") == 6, "spins replenished");
            game.Apply("spins", null, 1);
            m.Number(m.root, "spinsLeft", 4);
            game.Tick();
            Check(m.Value(m.root, "spinsLeft") == 4, "toggle off from hotkey");
            game.Apply("free_spin", true, 0);
            Check(m.Value(m.root, "freeSpinCredits") == 1 && m.Value(m.root, "spinCost") == 100, "native free spin");
            m.Number(m.root, "freeSpinCredits", 0);
            game.Tick();
            Check(m.Value(m.root, "freeSpinCredits") == 1, "credits maintained");
            game.Apply("free_spin", false, 0);
            Check(m.Value(m.root, "freeSpinCredits") == 0, "restore free spins");
            game.Apply("nudge", true, 0);
            Check(m.Value(m.ui, "_nudgeUsedSpinIndex") == -1 && m.Value(m.ui, "_nudgeUsedWaveId") == -1, "nudge");
            game.Apply("nudge", false, 0);
            Check(m.Value(m.ui, "_nudgeUsedSpinIndex") == 2 && m.Value(m.ui, "_nudgeBonusCount") == 0, "nudge restored");
            game.Apply("fast_core", true, 0);
            Check(m.Value(m.scroll, "spinCountdown") == 1 && m.Value(m.root, "spinCount") == 0, "one spin to core");
            game.Apply("fast_core", false, 0);
            Check(m.Value(m.scroll, "spinCountdown") == 4, "countdown restored");
            game.Apply("fast_core", true, 0);
            m.Number(m.scroll, "spinCountdown", 0);
            game.Tick();
            Check(m.Value(m.scroll, "spinCountdown") == 0, "do not cancel an earned choice");
            game.Apply("core_reroll", true, 0);
            Check(m.Value(m.root, "coreFreeRerollsRemaining") == 1 && m.Value(m.ui, "_coreSelectRerollCost") == 0,
                  "free core rerolls");
            game.Apply("shop_reroll", true, 0);
            Check(m.Value(m.ui, "_itemRerollCost") == 0 && m.Value(m.shop, "rerollCost") == 0 &&
                  m.Bits(m.ui, "_freeRerollPending") == CampaignFixture.Flag(true), "free shop rerolls");
        }
        Check(m.Value(m.ui, "_itemRerollCost") == 6 && m.Value(m.ui, "_coreSelectRerollCost") == 2 &&
              m.Value(m.root, "coreFreeRerollsRemaining") == 0, "disconnect restores native costs");
    }

    static void Odds()
    {
        var m = new CampaignFixture();
        using (var game = m.Open())
        {
            game.Apply("win", true, 0);
            Check(m.Value(m.rules, "forceWinProb") == 1 && m.Value(m.rules, "winSuppressProb") == 0, "win");
            game.Apply("jackpot", true, 0);
            Check(m.Value(m.weights, "W") == 1 && m.Value(m.weights, "H") == 0, "one weighted symbol");
            Check(m.Value(m.rules, "forceWinProb") == 0 && m.Bits(m.slot, "forceWinOnce") == CampaignFixture.Flag(false),
                  "single win cannot replace jackpot");
            game.Apply("jackpot", false, 0);
            Check(m.Value(m.weights, "W") == .2 && m.Value(m.weights, "D") == .1, "restore weights");
            Check(m.Value(m.rules, "forceWinProb") == 1, "win survives");
            m.Number(m.rules, "winSuppressProb", .55);
            game.Apply("win", false, 0);
            Check(m.Value(m.rules, "winSuppressProb") == .55, "preserve changes from game");
            game.Apply("jackpot", true, 0);
            m.Obsolete(m.weights, "H");
        }
        Check(m.Value(m.weights, "H") == 0, "do not restore through recycled slot");
    }

    static void Combat()
    {
        var m = new CampaignFixture();
        using (var game = m.Open())
        {
            foreach (var id in new[]{ "base_hp", "ally_hp", "god_mode", "one_hit" }) game.Apply(id, true, 0);
            Check(m.Value(m.player, "hp") == 75 && m.Value(m.enemy, "hp") == 500, "no unit writes in preparation");
            m.Combat(true);
            m.Number(m.field, "baseHP", 5);
            game.Tick();
            Check(m.Value(m.field, "baseHP") == 6, "base hp");
            Check(m.Value(m.player, "hp") == 100 && m.Bits(m.player, "invuln") == CampaignFixture.Flag(true), "ally");
            Check(m.Value(m.enemy, "hp") == 1 && m.Value(m.enemy, "maxhp") == 500, "one hit");
            m.Number(m.player, "hp", 0);
            m.Number(m.enemy, "hp", 0);
            game.Tick();
            Check(m.Value(m.player, "hp") == 0 && m.Value(m.enemy, "hp") == 0, "no resurrection");
            game.Apply("speed", true, 3);
            Check(game.Current("speed") == 3, "fast");
            game.Apply("speed", null, 1);
            Check(game.Current("speed") == 1 && game.Enabled("speed"), "normal");
            game.Apply("speed", false, 1);
            Check(game.Current("speed") == 2, "restore speed");
            m.Word(m.report, "mode", "endless");
            m.Number(m.field, "baseHP", 4);
            game.Tick();
            Check(!game.Playing && m.Value(m.field, "baseHP") == 4, "no endless");
            game.Apply("base_hp", false, 0);
            Check(!game.Enabled("base_hp"), "disable remains available");
            Reject<InvalidOperationException>(() => game.Apply("coins", true, 50), "no endless edits");
        }
    }

    static void NormalUnits()
    {
        var m = new CampaignFixture();
        m.Set(m.player, "invuln", Nil);
        m.Combat(true);
        using (var game = m.Open())
        {
            game.Apply("god_mode", true, 1);
            var buffer = m.Value(m.player, "hp");
            Check(buffer > 100 && m.Value(m.player, "maxhp") == 100, "basic ally protected without max HP edits");
            m.Number(m.player, "hp", buffer - 100);
            game.Tick();
            Check(m.Value(m.player, "hp") == buffer, "damage absorbed");
            m.Number(m.player, "hp", buffer - 12);
            game.Apply("god_mode", false, 1);
            Check(m.Value(m.player, "hp") == 75, "remove damaged buffer");
            game.Apply("god_mode", true, 1);
            m.Combat(false);
            game.Tick();
            Check(m.Value(m.player, "hp") == 75, "no buffer outside battle");
            m.Combat(true);
            game.Tick();
            m.Number(m.player, "hp", 0);
        }
        Check(m.Value(m.player, "hp") == 0, "leave dead unit alone");
        var fresh = new CampaignFixture();
        long wave = fresh.Table(4);
        fresh.Link(fresh.field, "wave", wave);
        fresh.Number(wave, "id", 4);
        using (var game = fresh.Open())
        {
            fresh.Number(wave, "id", 5);
            fresh.Number(fresh.root, "spinsLeft", 4);
            game.Tick();
            Check(game.MaxSpins == 4, "separate wave counters despite unchanged field.waveId");
        }
    }

    static void IncompleteAndUncertainState()
    {
        var m = new CampaignFixture();
        using (var game = m.Open())
        {
            game.Apply("spins", true, 1);
            int before = m.writes;
            m.Number(m.root, "spinsLeft", 1);
            m.unavailable = m.root;
            m.shortReads = 2;
            game.Tick();
            Check(game.WaitingForState && game.NextDelay == 60 && !game.Ready("spins"), "first short read pauses changes");
            Reject<InvalidOperationException>(() => game.Apply("coins", true, 100), "manual change while waiting");
            game.Tick();
            Check(game.NextDelay == 120 && m.writes == before, "no write while data is incomplete");
            game.Tick();
            Check(!game.WaitingForState && game.Ready("spins") && m.writes > before, "fresh state permits next tick");
            m.unavailable = m.field;
            m.shortReads = 3;
            game.Tick();
            game.Tick();
            Reject<IncompleteStateException>(() => game.Tick(), "third short read ends the session");
            Check(game.Failure != null && !game.Ready("spins"), "failed after consecutive errors only");
        }
        var optional = new CampaignFixture();
        using (var game = optional.Open())
        {
            optional.unavailable = optional.scroll;
            optional.shortReads = 1;
            game.Tick();
            Check(optional.shortReads == 0 && !game.WaitingForState, "optional data is not a mandatory read");
            optional.Set(optional.root, "spinCost", Nil);
            Reject<InvalidDataException>(() => game.Tick(), "invalid identity is never retried");
        }
        var changed = new CampaignFixture();
        int countAfter;
        using (var game = changed.Open())
        {
            game.Apply("spins", true, 1);
            changed.Number(changed.root, "spinsLeft", 1);
            changed.unconfirmed = "spinsLeft";
            Reject<IOException>(() => game.Tick(), "no confirmation for applied effect");
            countAfter = changed.writes;
            Check(game.Failure != null && !game.Ready("spins"), "uncertain result disables actions");
            Reject<InvalidOperationException>(() => game.Tick(), "no retries after uncertainty");
        }
        Check(countAfter == changed.writes, "no writes during cleanup after uncertainty");
    }

    static void ForeignState()
    {
        foreach (var key in new[] { "gameClear", "gameOver", "sandboxMode", "_endless" })
        {
            var m = new CampaignFixture();
            m.Bool(m.field, key, true);
            using (var game = m.Open())
            {
                Check(!game.Ready("coins") && !game.Ready("base_hp"), "ineligible " + key);
                Reject<InvalidOperationException>(()=>game.Apply("base_hp", true, 0), "ineligible " + key);
                Check(m.writes == 0, "untouched " + key);
            }
        }
        var startup = new CampaignFixture { loading = true };
        try
        {
            using (startup.Open()) throw new Exception("Attached before startup finished");
        }
        catch (InvalidOperationException e)
        {
            Check(e.Message == SlotReader.Loading, "only startup requests a retry");
        }
        startup.loading = false;
        using (startup.Open()) Check(startup.writes == 0, "retry can connect without changing the game");
        var bad = new CampaignFixture();
        bad.Set(bad.root, "spinCost", Nil);
        Reject<System.IO.InvalidDataException>(()=>bad.Open(), "missing required field");
        var source = new CampaignFixture();
        var cancelled = new CancellationToken(true);
        Reject<OperationCanceledException>(()=>new SlotCampaign(source, cancelled, Storage), "cancel");
        Check(source.writes == 0, "cancel did not write");
    }

    public static int Main()
    {
        try { Run(); return 0; }
        catch (Exception error)
        {
            Console.Error.WriteLine("Check {0}: {1} {2}", count + 1, error.GetType().Name, error.Message);
            return 1;
        }
        finally
        {
            if (Directory.Exists(Storage))
            {
                File.Delete(Path.Combine(Storage, "slotbound-local-runs.txt"));
                Directory.Delete(Storage);
            }
        }
    }

    static void Run()
    {
        Privacy();
        FinishAndRetry();
        Resume();
        Inventory();
        Spins();
        Odds();
        Combat();
        NormalUnits();
        IncompleteAndUncertainState();
        ForeignState();
        Console.WriteLine("Slotbound: {0} checks passed without access to a game process.", count);
    }
}
