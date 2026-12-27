using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;

namespace HEXSHIFT.Engine.Slotbound
{
    // A short read is distinct from a successfully read, incompatible object.
    sealed class IncompleteStateException : IOException
    {
        internal IncompleteStateException() : base("Slotbound 상태를 읽지 못했습니다. 다시 연결하세요.") { }
    }

    // Slotbound 1.0.5 uses the 64-bit LuaJIT data layout. Only existing numeric and
    // boolean fields are mutable. There are no object allocations in the game.
    interface ISlotData : IDisposable
    {
        bool Read(long address, byte[] bytes, int count);
        void Visit(CancellationToken cancel, Action<long, byte[], int> inspect);
        bool Commit(SlotField field, ulong value);
    }

    sealed class SlotField
    {
        internal const ulong Mask = (1UL << 47) - 1;
        internal readonly string Name;
        internal readonly long Owner, Address, Nodes;
        internal readonly ulong Key;
        internal ulong Raw;
        internal SlotField(string name, long owner, long address, long nodes, ulong key, ulong raw)
        {
            Name = name;
            Owner = owner;
            Address = address;
            Nodes = nodes;
            Key = key;
            Raw = raw;
        }

        // The same ownership and value checks apply before a change and
        // when confirming the result. A failed confirmation is not retried.
        internal bool Matches(ISlotData source, byte[] check, ulong expected)
        {
            if (!SlotReader.ValidAddress(Address) || !SlotReader.ValidAddress(Owner) ||
                !source.Read(Owner, check, 56)) return false;
            if (Nodes == 0)
            {
                if (Name != "originite" || Owner + 16 != Address ||
                    check[9] != 5 || check[10] != 1 || check[11] != 0 ||
                    BitConverter.ToInt64(check, 32) != Address) return false;
            }
            else
            {
                long index = Address - Nodes;
                if (check[9] != 11 || BitConverter.ToInt64(check, 40) != Nodes || index < 0 ||
                    index % 24 != 0 || index / 24 > BitConverter.ToInt32(check, 52) ||
                    Type(Key) != 4 ||
                    SlotReader.Text(source, (long)(Key & Mask), check) != Name) return false;
            }
            if (!source.Read(Address, check, 16) || BitConverter.ToUInt64(check, 0) != expected ||
                (Nodes != 0 && BitConverter.ToUInt64(check, 8) != Key)) return false;
            return true;
        }

        internal static int Type(ulong value) { return (int)(~value >> 47); }
        internal int Tag { get { return Type(Raw); } }
        internal long Reference { get { return (long)(Raw & Mask); } }
        internal bool Boolean { get { return Tag == 1 || Tag == 2; } }
        internal double Value
        {
            get
            {
                if (Boolean) return Tag == 2 ? 1 : 0;
                if (Tag == 13) return (int)Raw;
                return Tag > 13 ? BitConverter.Int64BitsToDouble((long)Raw) : double.NaN;
            }
        }

        internal bool InRange(double min, double max)
        {
            return Tag >= 13 && Value >= min && Value <= max;
        }

        internal bool Encode(double value, out ulong bits)
        {
            bits = Raw;
            if (double.IsInfinity(value) || double.IsNaN(value) || Math.Abs(value) > 1000000000) return false;
            if (Boolean && (value == 0 || value == 1))
                bits = (Raw & Mask) | (~(value == 1 ? 2UL : 1UL) << 47);
            else if (Tag == 13 && value == Math.Truncate(value))
                bits = (Raw & 0xffffffff00000000UL) | (uint)(int)value;
            else if (Tag > 13)
                bits = (ulong)BitConverter.DoubleToInt64Bits(value);
            else
                return false;
            return true;
        }
    }

    sealed class SlotTable
    {
        internal readonly long Address;
        internal readonly Dictionary<string, SlotField> Fields = new Dictionary<string, SlotField>(StringComparer.Ordinal);
        internal SlotTable(long address) { Address = address; }
        internal SlotField this[string name]
        {
            get
            {
                SlotField field;
                return Fields.TryGetValue(name, out field) ? field : null;
            }
        }

        internal bool Is(string name, int tag)
        {
            var field = this[name];
            return field != null && field.Tag == tag;
        }

        internal bool Number(string name, double min, double max)
        {
            var field = this[name];
            return field != null && field.InRange(min, max);
        }

        internal double Value(string name, double fallback = double.NaN)
        {
            var field = this[name];
            return field == null ? fallback : field.Value;
        }
    }

    sealed class SlotReader
    {
        internal const string Loading = "Slotbound 시작 화면을 불러오는 중입니다.";
        readonly ISlotData data;
        readonly byte[] header = new byte[64], nodes = new byte[4096 * 24], text = new byte[80];
        readonly Dictionary<long, string> names = new Dictionary<long, string>();

        // Restrict the game's data contract to the fields used by this module.
        static readonly HashSet<string> Keys = new HashSet<string>((
            "phase battlefield slot ui spin result active started checked won awarded mode gameClear gameOver " +
            "campaignRun sandboxMode _endless endless CurrentStage wave waveId id stage difficulty currentStage " +
            "allies enemies rosterUnits hp maxhp maxHp _baseMaxHP invuln _invulnT dead dying isBoss " +
            "shieldBlockCharges baseHP baseDamageBuffer battleFastForward battleFastForwardLevel " +
            "coins jungsu spinCost spinCostStep spinCount spinsLeft spinsInWave paidSpinsInWave freeSpinCredits " +
            "coreFreeRerollsRemaining coreSelectionsMade scrollIntroAnim spinCountdown countdownModalPending " +
            "_coreSelect _coreSelectRerollCost _itemRerollCost _paidRerollCost _freeRerollPending _shopMode " +
            "itemShop rerollCost paidRerollCost freeRerollPending _nudgeBonusCount _nudgeBonusWaveId " +
            "_nudgeUsedSpinIndex _nudgeUsedSpinWaveId _nudgeUsedWaveId " +
            "_nudgeEnabled _nudgeEnabledByIndex _wishJackpotNext _resonoJackpotNext _forceNextWinOnce forceWinOnce " +
            "grid finalGrid reelStrips forceWinProb winSuppressProb winTiers symbolWeights W M A S D H " +
            "startSpin onSpinEnd beginBattle unitGrades economy hiddenLuck __slotSettingsLeaveControlsPage " +
            "getOriginiteAmount setOriginiteAmount addOriginite spendOriginite " +
            "enabled submit status _setStatus invalidate boardName season view pending MAX_OUTBOX " +
            "queue began nextTry tries sendingMode sendingStage report runId").Split(' '), StringComparer.Ordinal);

        internal SlotReader(ISlotData data) { this.data = data; }

        internal static bool ValidAddress(long address)
        {
            return address >= 65536 && address <= (long)SlotField.Mask && (address & 7) == 0;
        }

        internal static string Text(ISlotData source, long address, byte[] bytes)
        {
            if (!ValidAddress(address) || !source.Read(address, bytes, bytes.Length) || bytes[9] != 4) return "";
            int n = BitConverter.ToInt32(bytes, 20);
            if (n < 1 || n >= bytes.Length - 24 || bytes[24 + n] != 0) return "";
            return Encoding.ASCII.GetString(bytes, 24, n);
        }

        internal string Word(SlotField field)
        {
            return field == null || field.Tag != 4 ? "" : Text(data, field.Reference, text);
        }

        internal SlotTable Table(long address, bool required = false)
        {
            if (!ValidAddress(address)) return null;
            if (!data.Read(address, header, 64))
            {
                if (required) throw new IncompleteStateException();
                return null;
            }
            if (header[9] != 11) return null;
            long node = BitConverter.ToInt64(header, 40);
            int mask = BitConverter.ToInt32(header, 52);
            if (!ValidAddress(node) || mask < 0 || mask > 4095 || (mask & (mask + 1)) != 0) return null;
            int count = (mask + 1) * 24;
            if (!data.Read(node, nodes, count))
            {
                if (required) throw new IncompleteStateException();
                return null;
            }
            var table = new SlotTable(address);
            for (int i = 0; i < count; i += 24)
            {
                ulong key = BitConverter.ToUInt64(nodes, i + 8);
                if (SlotField.Type(key) != 4) continue;
                ulong value = BitConverter.ToUInt64(nodes, i);
                if (SlotField.Type(value) == 0) continue;
                long id = (long)(key & SlotField.Mask);
                string name;
                if (!names.TryGetValue(id, out name))
                {
                    name = Text(data, id, text);
                    if (name.Length == 0) continue;
                    if (names.Count > 16384) names.Clear();
                    names[id] = name = Keys.Contains(name) ? name : "";
                }
                if (name.Length != 0)
                    table.Fields[name] = new SlotField(name, address, node + i, node, key, value);
            }
            return table;
        }

        internal SlotTable Child(SlotTable parent, string name, bool required = false)
        {
            return parent != null && parent.Is(name, 11) ? Table(parent[name].Reference, required) : null;
        }

        internal long FindGame(CancellationToken cancel)
        {
            var candidates = new List<long>();
            var policies = new List<long>();
            var submitKeys = new HashSet<long>();
            data.Visit(cancel, delegate(long start, byte[] buffer, int length)
            {
                for (int i = 0; i + 56 <= length; i += 8)
                {
                    if (buffer[i + 9] == 4 && buffer[i + 24] == 's' && BitConverter.ToInt32(buffer, i + 20) == 6 &&
                        Encoding.ASCII.GetString(buffer, i + 24, 6) == "submit")
                        submitKeys.Add(start + i);
                    if (buffer[i + 9] != 11 || buffer[i + 8] > 63) continue;
                    int mask = BitConverter.ToInt32(buffer, i + 52);
                    if (mask == 63 && ValidAddress(BitConverter.ToInt64(buffer, i + 40))) policies.Add(start + i);
                    if (mask != 1023 && mask != 2047 && mask != 4095) continue;
                    if (ValidAddress(BitConverter.ToInt64(buffer, i + 40)))
                        candidates.Add(start + i);
                }
            });
            long root = 0;
            bool incomplete = false;
            foreach (var tab in candidates)
            {
                cancel.ThrowIfCancellationRequested();
                var t = Table(tab);
                if (!IsGame(t))
                {
                    if (HasGameHeader(t)) incomplete = true;
                    continue;
                }
                if (root != 0 && root != tab)
                    throw new InvalidDataException("활성 게임을 구분할 수 없습니다.");
                root = tab;
            }
            if (root == 0 && incomplete)
                throw new InvalidDataException("Slotbound 게임 데이터를 확인할 수 없습니다.");
            if (root == 0) throw new InvalidOperationException(Loading);
            FindLeaderboard(policies, submitKeys, cancel);
            return root;
        }

        long leaderboard;
        void FindLeaderboard(List<long> candidates, HashSet<long> submitKeys, CancellationToken cancel)
        {
            foreach (long owner in candidates)
            {
                cancel.ThrowIfCancellationRequested();
                if (!data.Read(owner, header, 64) || header[9] != 11 || BitConverter.ToInt32(header, 52) != 63 ||
                    !data.Read(BitConverter.ToInt64(header, 40), nodes, 64 * 24)) continue;
                bool match = false;
                for (int i = 0; i < 64 * 24; i += 24)
                {
                    ulong key = BitConverter.ToUInt64(nodes, i + 8);
                    if (SlotField.Type(key) == 4 && submitKeys.Contains((long)(key & SlotField.Mask))) { match = true; break; }
                }
                if (!match || LeaderboardOption(owner) == null) continue;
                if (leaderboard != 0 && leaderboard != owner) { leaderboard = 0; return; }
                leaderboard = owner;
            }
        }

        // The board exposes a session-local participation switch. Both readers
        // must agree on its owner. Never touch submissions, results or the queue.
        internal SlotField LeaderboardOption() { return LeaderboardOption(leaderboard); }

        SlotField LeaderboardOption(long owner)
        {
            var board = Table(owner);
            if (board == null || !board.Is("submit", 8) || !board.Is("enabled", 8) ||
                !board.Is("_setStatus", 8) || !board.Is("invalidate", 8) || !board.Is("status", 8) ||
                !board.Is("boardName", 8) || !board.Number("MAX_OUTBOX", 1, 1000000)) return null;
            var back = Captured(board["submit"], 4);
            var option = Captured(board["enabled"], 0);
            var writer = Captured(board["submit"], 6);
            if (back == null || back.Tag != 11 || back.Reference != owner || option == null || option.Tag != 11 ||
                writer == null || writer.Raw != option.Raw) return null;
            var state = Table(option.Reference);
            if (state == null || !state.Is("queue", 11) || !state.Is("tries", 11) ||
                state["enabled"] == null || !state["enabled"].Boolean) return null;
            return state["enabled"];
        }

        static bool HasGameHeader(SlotTable t)
        {
            return t != null && t.Is("phase", 4) && t.Is("battlefield", 11) && t.Is("slot", 11);
        }

        internal static bool IsGame(SlotTable t)
        {
            return HasGameHeader(t) &&
                t.Number("coins", -1000000000, 1000000000) && t.Number("jungsu", 0, 1000000000) &&
                t.Number("spinsLeft", -1000, 1000000) && t.Number("spinCost", 0, 1000000000) &&
                t.Number("spinCount", 0, 10000000) && t.Number("coreFreeRerollsRemaining", 0, 1000000);
        }

        // Captured values are data. Never invoke a function or read/modify its instructions.
        SlotField Captured(SlotField owner, int index)
        {
            if (owner == null || owner.Tag != 8 || index < 0 || index >= 32) return null;
            var p = owner.Reference;
            if (!ValidAddress(p) || !data.Read(p, header, 40) || header[9] != 8 ||
                header[10] != 0 || header[11] <= index || !data.Read(p + 40 + index * 8, header, 8)) return null;
            long cell = BitConverter.ToInt64(header, 0);
            if (!ValidAddress(cell) || !data.Read(cell, header, 40) || header[9] != 5 ||
                header[10] != 1 || BitConverter.ToInt64(header, 32) != cell + 16) return null;
            return new SlotField("originite", cell, cell + 16, 0, 0, BitConverter.ToUInt64(header, 16));
        }

        internal SlotTable Rules(SlotTable slot, SlotTable field)
        {
            // Both gameplay routes must refer to the same live rules table.
            var first = Captured(Captured(slot["startSpin"], 2), 0);
            var second = Captured(Captured(field["beginBattle"], 6), 2);
            if (first == null || second == null || first.Tag != 11 || first.Raw != second.Raw) return null;
            var config = Table(first.Reference);
            if (config == null || !config.Is("economy", 11) || !config.Is("hiddenLuck", 11)) return null;
            var rules = Child(config, "slot");
            return rules != null && rules.Number("forceWinProb", 0, 1) && rules.Number("winSuppressProb", 0, 1)
                && rules.Is("winTiers", 11) && rules.Is("symbolWeights", 11) ? rules : null;
        }

        internal SlotField Originite(SlotTable game)
        {
            var menu = Captured(Captured(game["__slotSettingsLeaveControlsPage"], 0), 3);
            if (menu == null || menu.Tag != 11) return null;
            var wallet = Table(menu.Reference);
            if (wallet == null) return null;
            var amount = Captured(wallet["getOriginiteAmount"], 0);
            if (amount == null || !amount.InRange(0, 1000000000)) return null;
            foreach (var method in new[] { "setOriginiteAmount", "addOriginite", "spendOriginite" })
            {
                var same = Captured(wallet[method], 0);
                if (same == null || same.Address != amount.Address) return null;
            }
            return amount;
        }

        internal IEnumerable<SlotTable> Units(SlotTable field, string side)
        {
            if (field == null || !field.Is(side, 11)) yield break;
            long p = field[side].Reference;
            if (!ValidAddress(p) || !data.Read(p, header, 64) || header[9] != 11) yield break;
            int size = BitConverter.ToInt32(header, 48);
            long array = BitConverter.ToInt64(header, 16);
            if (!ValidAddress(array) || size < 2 || size > 1025) yield break;
            var bytes = new byte[size * 8];
            if (!data.Read(array, bytes, bytes.Length)) yield break;
            for (int i = 1; i < size; i++)
            {
                ulong entry = BitConverter.ToUInt64(bytes, 8 * i);
                if (SlotField.Type(entry) != 11) continue;
                var unit = Table((long)(entry & SlotField.Mask));
                if (unit == null || !unit.Number("hp", double.Epsilon, 1000000000) ||
                    unit.Is("dead", 2) || unit.Is("dying", 2)) continue;
                yield return unit;
            }
        }
    }
}
