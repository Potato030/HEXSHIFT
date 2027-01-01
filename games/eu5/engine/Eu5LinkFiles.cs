using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace HEXSHIFT.Engine.Eu5
{
    // Only temporary HEXSHIFT files are created. The playset and the
    // game's own widgets and scripted actions are left intact.
    internal sealed partial class Eu5LinkFiles : IDisposable
    {
        // Keep this window distinct from clients whose only entry point was
        // a registration file present during the game's initial load.
        internal const string Name = "hexshift_eu5_runtime";
        const string PreviousName = "hexshift_link_probe";
        const string Prefix = "\uFEFF# HEXSHIFT EU5 temporary v1 ";
        const string GrantsMark = "# HEXSHIFT repeat grants ";
        const string InertMark = "# HEXSHIFT expired grants ";
        const string CountryFile = "a8640f3d59b1d4c1c5514f213640c3ef9a49e6eaac2b35cec0bf17b464e6f8f2";
        const string DefaultsFile = "8d5bd3339e822b90a3095e5a8487a6f5b1a4b7e6d75dce698479958cac3b1a81";
        internal static string Documents
        {
            get
            {
                string home = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (String.IsNullOrEmpty(home)) throw new IOException("문서 폴더를 찾을 수 없습니다.");
                return Path.Combine(home, "Paradox Interactive", "Europa Universalis V");
            }
        }

        internal readonly string Log;
        internal bool MovementAvailable { get; private set; }
        internal bool LocationCapAvailable { get; private set; }
        internal readonly int Pid;
        internal readonly string[] Goods;
        readonly string window, registry, scripts, grants, repeatWindow;
        string grantSession;
        decimal grantFood, previousFood;
        readonly EventWaitHandle owner;
        FileStream retirement;
        Eu5RepeatGuard guard;
        string repeatSession;
        readonly Dictionary<string, byte[]> owned = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        bool madeRun, disposed;

        internal static void CheckPath(string path)
        {
            if (String.IsNullOrEmpty(path) || !Path.IsPathRooted(path) || path.StartsWith(@"\\", StringComparison.Ordinal))
                throw new IOException("EU5 로컬 경로를 확인하세요.");
            for (string p = Path.GetFullPath(path); !String.IsNullOrEmpty(p); p = Path.GetDirectoryName(p))
            {
                try
                {
                    if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                        throw new IOException("연결된 폴더에서는 EU5 연동을 사용할 수 없습니다.");
                }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
            }
        }

        static byte[] Read(string path)
        {
            CheckPath(path);
            if (new FileInfo(path).Length > 1024 * 1024) throw new InvalidDataException("EU5 파일 크기를 확인하세요.");
            return File.ReadAllBytes(path);
        }

        static string Hash(byte[] buffer)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(buffer)).Replace("-", "").ToLowerInvariant();
        }

        static void Require(bool ok)
        {
            if (!ok) throw new InvalidDataException("EU5 연동 파일이 변경되어 원본을 유지했습니다.");
        }

        static byte[] Stamp(string text)
        {
            return Encoding.UTF8.GetBytes(Prefix + Hash(Encoding.UTF8.GetBytes(text)) + "\n" + text);
        }

        static bool Ours(byte[] bytes)
        {
            string s = Encoding.UTF8.GetString(bytes);
            int at = s.IndexOf('\n');
            return at == Prefix.Length + 64 && s.StartsWith(Prefix, StringComparison.Ordinal) &&
                bytes.SequenceEqual(Stamp(s.Substring(at + 1)));
        }

        bool Put(string path, string text)
        {
            Require(!disposed);
            CheckPath(path);
            byte[] previous;
            if (owned.TryGetValue(path, out previous)) Require(Read(path).SequenceEqual(previous));
            else if (File.Exists(path))
            {
                // The constructor already recovered abandoned grants. A file
                // that appeared since then is not part of this connection.
                Require(path != grants);
                previous = Read(path);
                Require(Ours(previous));
            }
            byte[] bytes = Stamp(text);
            bool changed = previous == null || !bytes.SequenceEqual(previous);
            if (changed) Replace(path, previous, bytes);
            owned[path] = bytes;
            return changed;
        }

        static void Replace(string path, byte[] previous, byte[] bytes)
        {
            string temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush(true);
                }
                if (previous == null) File.Move(temp, path);
                else
                {
                    Require(Read(path).SequenceEqual(previous));
                    File.Replace(temp, path, null);
                }
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }

        internal static void CheckRepeatPath(string path)
        {
            CheckPath(path);
            Require(String.Equals(path, Path.GetFullPath(path), StringComparison.OrdinalIgnoreCase) &&
                path.EndsWith(Path.DirectorySeparatorChar + Path.Combine("game", "main_menu", "gui", Name + ".gui"),
                    StringComparison.OrdinalIgnoreCase));
        }

        // Preserve only the already-generated cleanup states. A delayed
        // expiry cannot edit the next session or a file edited by the user.
        static byte[] WithoutRepeats(byte[] previous, string session)
        {
            string text = Encoding.UTF8.GetString(previous);
            string marker = Eu5Widget.RepeatEnd(session);
            int at = text.IndexOf(marker, StringComparison.Ordinal);
            if (at < 0 || !text.EndsWith("}\n", StringComparison.Ordinal)) return null;
            string tail = text.Substring(at + marker.Length);
            return Stamp(Eu5Widget.Window(tail.Substring(0, tail.Length - 2)));
        }

        static string GrantsPath(string content)
        {
            return Path.Combine(content, "in_game", "common", "scripted_guis", Eu5Grants.FileName);
        }

        // Removing a GUI file need not unload an already-created instance.
        // Keep the same action names but make every definition a no-op. An
        // interrupted session's inert file is reclaimed on the next attach.
        static byte[] WithoutGrants(byte[] previous, string session)
        {
            if (!Ours(previous)) return null;
            string body = Encoding.UTF8.GetString(previous).Substring(Prefix.Length + 65);
            if (!body.StartsWith(GrantsMark + session + "\n", StringComparison.Ordinal)) return null;
            var keys = Regex.Matches(body, @"(?m)^hs5_" + session + @"_(?:morale|(?:food|both)_[0-9]{1,6})(?= = \{)");
            Require(keys.Count > 0 && keys.Count <= 5);
            var inert = new StringBuilder(InertMark + session + "\n");
            foreach (Match key in keys)
                inert.Append(key.Value).Append(" = {\n ai_is_valid = { always = no }\n is_valid = { always = no }\n effect = { }\n}\n");
            return Stamp(inert.ToString());
        }

        static void ExpireGrants(string path, string session)
        {
            if (!File.Exists(path)) return;
            var previous = Read(path);
            var inert = WithoutGrants(previous, session);
            if (inert != null) Replace(path, previous, inert);
        }

        internal static void Expire(string path, string session)
        {
            Eu5Widget.CheckTicket(session);
            CheckRepeatPath(path);
            string content = Directory.GetParent(Path.GetDirectoryName(path)).Parent.FullName;
            // A reader can briefly lock any one of these. Disable whichever
            // parts are accessible now, and let the guard retry the rest.
            try { ExpireGrants(GrantsPath(content), session); }
            finally
            {
                try { ExpireRepeatWindow(WindowPath(content), session); }
                finally { ExpireRequests(path, session); }
            }
        }

        static void ExpireRequests(string path, string session)
        {
            if (!File.Exists(path)) return;
            var previous = Read(path);
            if (!Ours(previous)) return;
            var idle = WithoutRepeats(previous, session);
            if (idle != null) Replace(path, previous, idle);
        }

        // Resolve names from one immutable session. While EU5 reloads an
        // edited amount, the preceding widget still needs its own actions.
        // Keep at most the last two quantities, even across many edits.
        internal bool PrepareGrants(string session, string tag, decimal food)
        {
            CheckPath(grants);
            if (!Directory.Exists(Path.GetDirectoryName(grants)))
                throw new IOException("EU5 자동 지급 폴더를 확인하세요.");
            if (grantSession != null) Require(grantSession == session);
            decimal current = food == 0 ? grantFood : food;
            decimal prior = current == grantFood ? previousFood : grantFood;
            string body = Eu5Grants.Definitions(session, tag, current);
            if (prior > 0) body += Eu5Grants.FoodEntries(session, tag, prior);
            bool changed = Put(grants, GrantsMark + session + "\n" + body);
            grantSession = session;
            grantFood = current;
            previousFood = prior;
            return changed;
        }

        internal void ArmRepeats(string session)
        {
            CheckRepeatPath(window);
            Eu5Widget.CheckTicket(session);
            if (guard != null)
            {
                Require(repeatSession == session && guard.Renew());
                return;
            }
            guard = new Eu5RepeatGuard(window, session);
            repeatSession = session;
        }

        internal bool RenewRepeats()
        {
            return guard != null && guard.Renew();
        }

        void RecognizeExpiry()
        {
            if (guard == null) return;
            byte[] previous;
            if (owned.TryGetValue(grants, out previous) && File.Exists(grants))
            {
                var inert = WithoutGrants(previous, repeatSession);
                if (inert != null && Read(grants).SequenceEqual(inert)) owned[grants] = inert;
            }
            if (!owned.TryGetValue(window, out previous) || !File.Exists(window)) return;
            var idle = WithoutRepeats(previous, repeatSession);
            if (idle != null && Read(window).SequenceEqual(idle)) owned[window] = idle;
        }

        void Remove(string path)
        {
            byte[] previous;
            if (!owned.TryGetValue(path, out previous)) return;
            if (File.Exists(path))
            {
                if (path == repeatWindow)
                    RemoveWindow(path, repeatSession, Hash(previous), RepeatMark);
                else if (path == grants)
                    DeleteChecked(path, bytes => bytes.SequenceEqual(previous));
                else
                {
                    Require(Read(path).SequenceEqual(previous));
                    File.Delete(path);
                }
            }
            owned.Remove(path);
        }

        internal static string RunFile(string ticket)
        {
            Eu5Widget.CheckTicket(ticket);
            return "hexshift_eu5_" + ticket + ".txt";
        }

        internal static Eu5LinkFiles Prepare(int pid, string exe)
        {
            CheckPath(exe);
            var dir = new FileInfo(exe).Directory;
            if (!File.Exists(exe) || dir == null || dir.Parent == null ||
                !String.Equals(Path.GetFileName(exe), "eu5.exe", StringComparison.OrdinalIgnoreCase) ||
                !String.Equals(dir.Name, "binaries", StringComparison.OrdinalIgnoreCase))
                throw new IOException("EU5 설치 위치를 확인하세요.");
            string content = Path.Combine(dir.Parent.FullName, "game");
            string common = Path.Combine(content, "main_menu", "common");
            Require(Hash(Read(Path.Combine(common, "static_modifiers", "country.txt"))) == CountryFile &&
                Hash(Read(Path.Combine(common, "script_values", "default_values.txt"))) == DefaultsFile);
            var goods = new HashSet<string>(StringComparer.Ordinal);
            foreach (string file in new[] { "00_raw_materials", "01_plantation_goods", "02_produced_goods", "03_food", "04_special" })
            {
                string source = Encoding.UTF8.GetString(Read(Path.Combine(content, "in_game", "common", "goods", file + ".txt"))).TrimStart('\uFEFF');
                foreach (Match match in Regex.Matches(source, @"(?m)^([a-z][a-z0-9_]{0,47})\s*=\s*\{"))
                    goods.Add(match.Groups[1].Value);
            }
            Require(goods.Count > 0 && goods.Count < 200);
            // The country's movement bonus is defined in a separate stock file.
            // Its absence must not disable the remaining actions.
            return new Eu5LinkFiles(pid, content, Documents, goods.OrderBy(k => k, StringComparer.Ordinal).ToArray())
            {
                MovementAvailable = MatchesModifier(common, "character.txt", "aba913bb02a2692aff9fa4b8b3b1f788ca471aa9eb246ef6608ada9f0813d977"),
                LocationCapAvailable = MatchesModifier(common, "location.txt", "6fc3a079af4529141e5307ab60a2eb3133406b1f3c3ade14a230b6634192904d")
            };
        }

        static bool MatchesModifier(string common, string file, string hash)
        {
            try
            {
                return Hash(Read(Path.Combine(common, "static_modifiers", file))) == hash;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return false;
        }

        internal Eu5LinkFiles(int pid, string content, string documents, string[] goods)
        {
            Pid = pid;
            Goods = goods;
            Log = Path.Combine(documents, "logs", "error.log");
            scripts = Path.Combine(documents, "run");
            string gui = Path.Combine(content, "main_menu", "gui");
            window = Path.Combine(gui, Name + ".gui");
            registry = Path.Combine(gui, "scripted_widgets", Name + ".txt");
            grants = GrantsPath(content);
            repeatWindow = WindowPath(content);
            CheckPath(Log);
            CheckPath(scripts);
            CheckRepeatPath(window);
            CheckPath(registry);
            Require(Directory.Exists(Path.GetDirectoryName(registry)) && Directory.Exists(documents));
            bool created;
            owner = new EventWaitHandle(false, EventResetMode.ManualReset, @"Local\HEXSHIFT.EU5." + pid, out created);
            if (!created)
            {
                owner.Dispose();
                throw new InvalidOperationException("다른 HEXSHIFT에서 EU5에 연결 중입니다.");
            }
            try
            {
                if (File.Exists(window)) Require(Ours(Read(window)));
                if (File.Exists(registry)) Require(Ours(Read(registry)));
                RecoverWindow(content);
                // An interrupted older client may have left inert files. The
                // shared process lease must be acquired before retiring them.
                foreach (string path in new[] { Path.Combine(gui, PreviousName + ".gui"),
                    Path.Combine(gui, "scripted_widgets", PreviousName + ".txt") })
                {
                    if (!File.Exists(path)) continue;
                    byte[] old = Read(path);
                    if (Ours(old)) { owned[path] = old; Remove(path); }
                }
                if (!Directory.Exists(scripts))
                {
                    Directory.CreateDirectory(scripts);
                    madeRun = true;
                }
                else
                {
                    // Recover only complete, stamped command files abandoned
                    // by a previous interrupted session. Ignore other files.
                    foreach (string path in Directory.GetFiles(scripts, "hexshift_eu5_*.txt"))
                    {
                        if (!Regex.IsMatch(Path.GetFileName(path), @"\Ahexshift_eu5_[a-f0-9]{32}\.txt\z")) continue;
                        byte[] old = Read(path);
                        if (Ours(old)) { owned[path] = old; Remove(path); }
                    }
                }
                Restore();
                Put(registry, "gui/" + Name + ".gui = " + Name + "\n");
                // Recover a stamped definition left by a crashed session.
                // Unrelated files must not block non-repeating functions.
                if (File.Exists(grants))
                {
                    try
                    {
                        byte[] old = Read(grants);
                        if (Ours(old)) { owned[grants] = old; Remove(grants); }
                    }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                    catch (InvalidDataException) { }
                }
            }
            catch { Dispose(); throw; }
        }

        // Keep the cleanup-only command immutable while the game can call it.
        internal void ArmRetirement(string tag, string session)
        {
            string path = Path.Combine(scripts, RunFile(session));
            if (retirement != null)
            {
                Require(!disposed && retirement.Name == path);
                return;
            }
            Put(path, Eu5Stock.Retire(tag, session));
            retirement = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            Require(Read(path).SequenceEqual(owned[path]));
        }

        internal void Write(string ticket, string script, string widget)
        {
            Require(!disposed && owned.ContainsKey(registry) && Read(registry).SequenceEqual(owned[registry]));
            if (script != null) Put(Path.Combine(scripts, RunFile(ticket)), script);
            Put(window, widget);
        }

        internal void Complete(string ticket) { Remove(Path.Combine(scripts, RunFile(ticket))); }
        internal void Disarm()
        {
            // Definitions are registered before the guard starts. A failed
            // first mount or cancellation can leave just that file to retire.
            if (guard == null && grantSession == null) return;
            if (guard != null) Require(WithoutRepeats(owned[window], repeatSession) == null);
            try { Remove(repeatWindow); }
            finally { Remove(grants); }
            grantSession = null;
            grantFood = previousFood = 0;
            if (guard != null) guard.Dispose();
            guard = null;
            repeatSession = null;
        }

        internal void Restore(Eu5Widget watch = null)
        {
            RecognizeExpiry();
            Put(window, watch == null ? Eu5Widget.Window("") : watch.Idle());
            // Cancel only after the game no longer has an armed widget.
            Disarm();
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            Exception failure = null;
            try
            {
                try { RecognizeExpiry(); } catch (Exception e) { failure = e; }
                if (retirement != null) retirement.Dispose();
                // A changed file is left alone, without blocking cleanup of the
                // remaining files. Never recursively remove a user directory.
                foreach (string path in owned.Keys.OrderBy(p => p == grants ? 3 : p == registry ? 2 : p == window ? 1 : 0).ToArray())
                    try { Remove(path); } catch (Exception e) { failure = e; }
                if (madeRun)
                {
                    CheckPath(scripts);
                    if (Directory.Exists(scripts) && !Directory.EnumerateFileSystemEntries(scripts).Any())
                        Directory.Delete(scripts, false);
                }
            }
            finally
            {
                try
                {
                    if (guard != null) guard.Close(!owned.ContainsKey(window) &&
                        !owned.ContainsKey(repeatWindow) && !owned.ContainsKey(grants));
                }
                finally { owner.Dispose(); }
            }
            if (failure != null) throw failure;
        }
    }
}
