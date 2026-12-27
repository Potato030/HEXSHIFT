using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;

namespace HEXSHIFT.Engine.Slotbound
{
    sealed class SlotCampaign : IDisposable
    {
        readonly ISlotData data;
        readonly SlotReader reader;
        readonly LocalRuns localRuns;
        string currentRunId, currentRunHash;
        readonly long root;
        readonly HashSet<string> toggles = new HashSet<string>(StringComparer.Ordinal);
        readonly Dictionary<long, Temporary> changes = new Dictionary<long, Temporary>();
        readonly HashSet<long> owned = new HashSet<long>();
        readonly List<long> remove = new List<long>();
        internal SlotTable game, field, slot, ui, rules, weights, scroll, spin, itemShop;
        internal SlotField originite;
        internal string Phase { get; private set; }
        internal bool Playing { get; private set; }
        internal bool LocalOnly { get; private set; }
        int incompleteReads;
        readonly byte[] confirmation = new byte[80];
        internal string Failure { get; private set; }
        internal bool WaitingForState { get { return incompleteReads > 0; } }
        internal int NextDelay { get { return WaitingForState ? 60 * incompleteReads : Playing ? 20 : 300; } }
        internal double Speed { get; private set; }
        internal double MaxLife, MaxSpins;
        internal int Allies, Enemies, Shielded, Healed, Weakened;
        internal long lastRun;
        int lastWave = -1;
        static readonly string[] Symbols = { "W", "M", "A", "S", "D", "H" };

        sealed class Temporary
        {
            internal SlotField Field;
            internal ulong Original;
            internal double NormalMax;
        }

        internal SlotCampaign(ISlotData session, CancellationToken cancel, string directory)
        {
            data = session;
            reader = new SlotReader(session);
            root = reader.FindGame(cancel);
            localRuns = new LocalRuns(directory);
            Speed = 2;
            ReadState();
            cancel.ThrowIfCancellationRequested();
            if (localRuns.Contains(currentRunHash)) ProtectRun(false);
        }

        internal bool Enabled(string id) { return toggles.Contains(id); }
        internal bool Running { get { return toggles.Count != 0 || changes.Count != 0; } }
        internal bool InSpin { get { return Playing && Phase == "spin"; } }

        internal bool Ready(string id)
        {
            if (WaitingForState || Failure != null) return false;
            if (Enabled(id)) return true;
            if (id == "originite")
                return originite != null && (Playing || Phase == "menu" || Phase == "upgrade");
            if (!Playing) return false;
            switch (id)
            {
                case "coins": case "jungsu": case "base_hp": case "spins":
                case "ally_hp": case "god_mode": case "one_hit": return true;
                case "nudge": case "shop_reroll": case "core_reroll": return ui != null;
                case "fast_core": return scroll != null && scroll.Number("spinCountdown", 0, 100);
                case "free_spin": return game.Number("freeSpinCredits", 0, 100000);
                case "jackpot": return HasWeights();
                case "win": return rules != null;
                case "speed": return field.Number("battleFastForwardLevel", 1, 3) &&
                    field["battleFastForward"] != null && field["battleFastForward"].Boolean;
                default: return false;
            }
        }

        bool HasWeights()
        {
            if (weights == null) return false;
            double sum = 0;
            foreach (var symbol in Symbols)
            {
                if (!weights.Number(symbol, 0, 1)) return false;
                sum += weights.Value(symbol);
            }
            return Math.Abs(sum - 1) < 0.00001;
        }

        internal decimal? Current(string id)
        {
            if (WaitingForState || Failure != null) return null;
            if (id == "originite" && originite != null) return (decimal)originite.Value;
            if (!Playing) return null;
            if (id == "coins" || id == "jungsu") return (decimal)game.Value(id);
            if (id == "base_hp") return (decimal)field.Value("baseHP");
            if (id == "spins") return (decimal)game.Value("spinsLeft");
            if (id == "speed" && field.Number("battleFastForwardLevel", 1, 3))
                return field.Is("battleFastForward", 2) ? (decimal)field.Value("battleFastForwardLevel") : 1;
            return null;
        }

        void ReadState()
        {
            game = reader.Table(root, true);
            if (!SlotReader.IsGame(game)) throw new InvalidDataException("Slotbound 게임 상태가 바뀌었습니다. 다시 연결하세요.");
            field = reader.Child(game, "battlefield", true);
            slot = reader.Child(game, "slot", true);
            if (field == null || slot == null || !field.Is("mode", 4) || !field.Number("baseHP", -1000000, 1000000))
                throw new InvalidDataException("Slotbound 전투 정보를 확인할 수 없습니다.");
            ui = reader.Child(field, "ui");
            itemShop = reader.Child(ui, "itemShop");
            var report = reader.Child(reader.Child(field, "campaignRun"), "report");
            scroll = reader.Child(game, "scrollIntroAnim");
            spin = reader.Child(slot, "spin");
            Phase = reader.Word(game["phase"]);
            string mode = reader.Word(field["mode"]);
            Playing = (Phase == "spin" || Phase == "battle" || Phase == "shop" || Phase == "core") &&
                (mode == "spin" || mode == "battle") && field.Is("sandboxMode", 1) &&
                field.Is("gameOver", 1) && field.Is("gameClear", 1) && report != null &&
                reader.Word(report["mode"]) == "campaign" &&
                !Flag(field, "_endless") && !Flag(game, "_endless") && !Flag(field, "endless") &&
                field.Number("waveId", 1, 1000) && field.Number("difficulty", 1, 3) &&
                game.Number("CurrentStage", 1, 6) && field.Value("baseHP") > 0;
            originite = reader.Originite(game);
            rules = reader.Rules(slot, field);
            weights = reader.Child(rules, "symbolWeights");
            string runId = Playing ? reader.Word(report["runId"]) : null;
            if (currentRunId != runId)
            {
                currentRunId = runId;
                currentRunHash = LocalRuns.Fingerprint(runId);
                lastRun = 0;
            }
            if (!Playing)
            {
                lastRun = 0;
                lastWave = -1;
                return;
            }

            long run = field["campaignRun"].Reference;
            if (run != lastRun)
            {
                lastRun = run;
                lastWave = -1;
                MaxLife = field.Value("baseHP");
            }
            // The top-level waveId can remain 1 throughout a campaign. The
            // nested wave counter advances when the battlefield is started.
            var wave = reader.Child(field, "wave");
            int waveNumber = wave != null && wave.Number("id", 0, 1000)
                ? (int)wave.Value("id") : (int)field.Value("waveId");
            if (lastWave != waveNumber)
            {
                lastWave = waveNumber;
                MaxSpins = Math.Max(1, game.Value("spinsLeft"));
            }
            MaxLife = Math.Max(MaxLife, field.Value("baseHP"));
            MaxSpins = Math.Max(MaxSpins, game.Value("spinsLeft"));
        }

        static bool Flag(SlotTable table, string name)
        {
            return table[name] != null && !table.Is(name, 1);
        }

        internal void Apply(string id, bool? enabled, decimal value)
        {
            if (Failure != null) throw new InvalidOperationException(Failure);
            if (WaitingForState) throw new InvalidOperationException("게임 상태를 다시 확인하고 있습니다.");
            ReadState();
            if (!Ready(id)) throw new InvalidOperationException("게임 상태를 확인한 뒤 다시 시도하세요.");
            if (id == "coins" || id == "jungsu" || id == "originite")
            {
                if (value < 0 || value > (id == "coins" ? 9999999 : 99999) || value != Math.Truncate(value))
                    throw new ArgumentOutOfRangeException("value");
                var target = id == "originite" ? reader.Originite(game) : game[id];
                ProtectRun(Playing);
                if (target == null || !Set(target, (double)value, false))
                    throw new InvalidOperationException("현재 수치가 바뀌어 적용하지 않았습니다.");
                ReadState();
                if (Current(id) != value) throw new InvalidOperationException("변경한 수치를 확인할 수 없습니다.");
                return;
            }
            bool on = enabled ?? (id == "speed" || !Enabled(id));
            if (on && !Playing) throw new InvalidOperationException("캠페인을 시작하세요.");
            if (on && id == "speed")
            {
                if (value != Math.Truncate(value) || value < 1 || value > 3) throw new ArgumentOutOfRangeException("value");
                Speed = (double)value;
            }
            if (on)
            {
                ProtectRun(true);
                toggles.Add(id);
            }
            else
            {
                toggles.Remove(id);
                if (toggles.Count > 0 && Playing) ProtectRun(true);
            }
            Update();
            ReadState();
        }

        internal void Tick()
        {
            if (Failure != null) throw new InvalidOperationException(Failure);
            // Only retry an incomplete read before a change is attempted.
            // Invalid identities, failed protection and uncertain results
            // must reach the host immediately, without replaying an action.
            try { ReadState(); }
            catch (IncompleteStateException error)
            {
                if (++incompleteReads >= 3)
                {
                    Failure = error.Message;
                    throw;
                }
                return;
            }
            catch (InvalidDataException error)
            {
                Failure = error.Message;
                throw;
            }
            incompleteReads = 0;
            bool applying = Playing && toggles.Count > 0;
            if (LocalOnly || applying || localRuns.Contains(currentRunHash)) ProtectRun(applying);
            if (Running) Update();
        }

        // This is an opt-out for the lifetime of the game, including after
        // trainer disconnect. Re-enabling it on detach could submit a modified run.
        void ProtectRun(bool remember)
        {
            var option = reader.LeaderboardOption();
            if (option != null && option.Tag == 2 && Set(option, 0, false))
                option = reader.LeaderboardOption();
            if (option == null || option.Tag != 1)
            {
                Failure = "순위표 등록 해제를 확인할 수 없어 적용을 중단했습니다.";
                throw new InvalidOperationException(Failure);
            }
            LocalOnly = true;
            if (remember) localRuns.Remember(currentRunHash);
        }

        bool CommitChecked(SlotField field, ulong bits)
        {
            if (Failure != null) throw new InvalidOperationException(Failure);
            try
            {
                if (!data.Commit(field, bits)) return false;
                if (!field.Matches(data, confirmation, bits))
                    throw new IOException("변경 결과를 확인할 수 없어 중단했습니다. 게임 상태를 확인하세요.");
                return true;
            }
            catch (Exception error)
            {
                Failure = error.Message;
                throw;
            }
        }

        // Refills are consumed by the game. Temporary overrides are restored only
        // while their owner, key and last value still match what this session set.
        bool Set(SlotField f, double value, bool temporary)
        {
            ulong bits;
            if (f == null || !f.Encode(value, out bits)) return false;
            if (temporary) owned.Add(f.Address);
            if (bits == f.Raw) return true;
            if (!CommitChecked(f, bits)) return false;
            if (temporary)
            {
                Temporary saved;
                if (!changes.TryGetValue(f.Address, out saved) || saved.Field.Owner != f.Owner ||
                    saved.Field.Key != f.Key || saved.Field.Raw != f.Raw)
                    changes[f.Address] = new Temporary { Field = f, Original = f.Raw };
                else saved.Field = f;
            }
            f.Raw = bits;
            return true;
        }

        void Hold(SlotTable table, string key, double value, double min, double max)
        {
            if (table != null && table.Number(key, min, max)) Set(table[key], value, true);
        }

        void Switch(SlotTable table, string key, bool value)
        {
            if (table != null && table[key] != null && table[key].Boolean) Set(table[key], value ? 1 : 0, true);
        }

        void Restore()
        {
            remove.Clear();
            foreach (var entry in changes)
            {
                if (owned.Contains(entry.Key)) continue;
                var saved = entry.Value;
                if (saved.NormalMax > 0)
                {
                    // A hit may have consumed part of the temporary buffer.
                    // Only remove the excess on the same, still living unit.
                    var unit = reader.Table(saved.Field.Owner);
                    var hp = unit == null ? null : unit["hp"];
                    if (hp != null && hp.Key == saved.Field.Key && hp.Address == saved.Field.Address &&
                        hp.Nodes == saved.Field.Nodes && hp.Value > saved.NormalMax && hp.Value <= saved.Field.Value &&
                        !unit.Is("dying", 2) && !unit.Is("dead", 2) && HealthLimit(unit) == saved.NormalMax)
                        CommitChecked(hp, saved.Original);
                }
                else CommitChecked(saved.Field, saved.Original);
                remove.Add(entry.Key);
            }
            foreach (long id in remove) changes.Remove(id);
        }

        void Update()
        {
            owned.Clear();
            if (Playing)
            {
                if (Enabled("base_hp"))
                {
                    Set(field["baseHP"], MaxLife, false);
                    if (field.Number("baseDamageBuffer", 0, 100000)) Set(field["baseDamageBuffer"], 0, false);
                }
                if (Enabled("speed"))
                {
                    Switch(field, "battleFastForward", Speed > 1);
                    Hold(field, "battleFastForwardLevel", Speed, 1, 3);
                }
                if (InSpin) PrepareSpin();
                if (Enabled("core_reroll"))
                {
                    if (game.Value("coreFreeRerollsRemaining") <= 1) Hold(game, "coreFreeRerollsRemaining", 1, 0, 1);
                    Hold(ui, "_coreSelectRerollCost", 0, 0, 100000);
                }
                if (Enabled("shop_reroll") && ui != null)
                {
                    Switch(ui, "_freeRerollPending", true);
                    Hold(ui, "_itemRerollCost", 0, 0, 100000);
                    Hold(ui, "_paidRerollCost", 0, 0, 100000);
                    Hold(itemShop, "rerollCost", 0, 0, 100000);
                    Hold(itemShop, "paidRerollCost", 0, 0, 100000);
                    Switch(itemShop, "freeRerollPending", true);
                }
                if (Phase == "battle") Combat();
            }
            Restore();
        }

        void PrepareSpin()
        {
            if (Enabled("spins")) Set(game["spinsLeft"], MaxSpins, false);
            if (Enabled("free_spin") && game.Value("freeSpinCredits") <= 1)
                Hold(game, "freeSpinCredits", 1, 0, 1);
            if (Enabled("nudge") && ui != null)
            {
                Hold(ui, "_nudgeUsedWaveId", -1, -1, 10000);
                Hold(ui, "_nudgeUsedSpinIndex", -1, -1, 10000000);
                Hold(ui, "_nudgeUsedSpinWaveId", -1, -1, 10000);
                Hold(ui, "_nudgeBonusWaveId", field.Value("waveId"), -1, 10000);
                if (ui.Value("_nudgeBonusCount") <= 1) Hold(ui, "_nudgeBonusCount", 1, 0, 1);
            }
            if (Enabled("fast_core") && scroll != null) PrepareCore();
            bool jackpot = Enabled("jackpot") && HasWeights();
            if (jackpot)
            {
                foreach (string key in Symbols)
                    Hold(weights, key, key == "W" ? 1 : 0, 0, 1);
            }
            if (Enabled("win") || jackpot)
            {
                Hold(rules, "winSuppressProb", 0, 0, 1);
                Hold(rules, "forceWinProb", jackpot ? 0 : 1, 0, 1);
                if (!jackpot) Switch(slot, "forceWinOnce", true);
            }
        }

        void PrepareCore()
        {
            // The scroll countdown is independent of spinCount, which also drives
            // item effects and run statistics. Leave the actual spin history intact.
            if (spin == null || !spin.Is("active", 1) || Flag(ui ?? game, "_coreSelect") ||
                scroll.Is("countdownModalPending", 2) || !scroll.Number("spinCountdown", 1, 70))
            {
                if (scroll.Value("spinCountdown") == 1) owned.Add(scroll["spinCountdown"].Address);
                return;
            }
            Hold(scroll, "spinCountdown", 1, 1, 70);
        }

        static double HealthLimit(SlotTable unit)
        {
            return unit.Value("maxhp", unit.Value("maxHp", unit.Value("_baseMaxHP")));
        }

        // Basic allies in 1.0.5 do not always have a native invulnerability
        // field. Give only their in-battle HP a buffer. Never change max HP.
        void GuardAlly(SlotTable unit)
        {
            double max = HealthLimit(unit);
            if (!(max >= 1 && max <= 10000000)) return;
            var hp = unit["hp"];
            Temporary saved;
            bool existing = changes.TryGetValue(hp.Address, out saved) && saved.NormalMax == max &&
                saved.Field.Owner == hp.Owner && saved.Field.Key == hp.Key && saved.Field.Nodes == hp.Nodes;
            if (!existing && hp.Value > max) return;
            double buffer = Math.Ceiling(max * 100);
            if (hp.Value > buffer) return;
            owned.Add(hp.Address);
            if (hp.Value < buffer)
            {
                ulong original = existing && hp.Value > max ? saved.Original : hp.Raw;
                if (!Set(hp, buffer, false)) return;
                changes[hp.Address] = new Temporary { Field = hp, Original = original, NormalMax = max };
            }
            Shielded++;
        }

        void Combat()
        {
            Allies = Enemies = 0;
            if (Enabled("ally_hp") || Enabled("god_mode"))
                foreach (var unit in reader.Units(field, "allies"))
                {
                    Allies++;
                    if (Enabled("god_mode"))
                    {
                        if (unit["invuln"] != null && unit["invuln"].Boolean)
                        {
                            Switch(unit, "invuln", true);
                            Shielded++;
                        }
                        else if (unit.Number("_invulnT", 0, 10))
                        {
                            Hold(unit, "_invulnT", 1, 0, 10);
                            Shielded++;
                        }
                        else GuardAlly(unit);
                    }
                    if (Enabled("ally_hp"))
                    {
                        double max = HealthLimit(unit);
                        if (max >= 1 && max <= 1000000000 && max > unit.Value("hp") && Set(unit["hp"], max, false)) Healed++;
                    }
                }
            if (Enabled("one_hit"))
                foreach (var unit in reader.Units(field, "enemies"))
                {
                    Enemies++;
                    if (unit.Value("hp") > 1 && Set(unit["hp"], 1, false)) Weakened++;
                }
        }

        public void Dispose()
        {
            toggles.Clear();
            owned.Clear();
            try
            {
                if (changes.Count > 0 && !WaitingForState && Failure == null)
                {
                    var option = reader.LeaderboardOption();
                    if (option != null && option.Tag == 1) Restore();
                }
            }
            finally { data.Dispose(); }
        }
    }
}
