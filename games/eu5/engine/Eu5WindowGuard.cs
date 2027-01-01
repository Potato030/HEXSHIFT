using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

namespace HEXSHIFT.Engine.Eu5
{
    internal sealed partial class Eu5LinkFiles
    {
        const string AudioFile = "audio_ui.gui";
        const string AudioHash = "5503fee1370d0b646b32a4617e88bf95ced28ea046fea677bae61ac461993d08";
        const string StartupMark = "# HEXSHIFT temporary window ";
        const string RepeatMark = "# HEXSHIFT repeat window ";
        readonly string repeatSourceHash = AudioHash;
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetFileInformationByHandle(SafeFileHandle handle, int infoClass,
            ref byte disposition, uint size);

        static string WindowPath(string content)
        {
            return Path.Combine(content, "in_game", "gui", AudioFile);
        }

        // EU5 hot-reloads a known GUI while a map is open, but reads the
        // scripted_widgets registry only during startup. Use a vacant second
        // mount point. Never open the shipped main_menu file for writing.
        internal static byte[] WindowBytes(string source, Eu5Widget widget, string ticket)
        {
            return WithChild(source, AudioHash, StartupMark + ticket, widget.StartWindow(ticket));
        }

        static byte[] WithChild(string source, string expectedHash, string marker, string child)
        {
            const string anchor = "name = \"audio_ui_window\"";
            if (!File.Exists(source)) return null;
            byte[] original = Read(source);
            if (Hash(original) != expectedHash) return null;
            string body = Encoding.UTF8.GetString(original).TrimStart('\uFEFF');
            int at = body.IndexOf(anchor, StringComparison.Ordinal);
            if (at < 0 || at != body.LastIndexOf(anchor, StringComparison.Ordinal)) return null;
            return Stamp(marker + "\n" + body.Insert(at + anchor.Length, "\n" + child));
        }

        // A runtime-created window can disappear while playing. Keep only
        // the clock-driven children on a normally mounted screen. A bootstrap
        // file, mod or unknown replacement must never be adopted as our own.
        internal void PrepareRepeatWindow(string session, string body)
        {
            Eu5Widget.CheckTicket(session);
            CheckRepeatPath(window);
            Require(!disposed && guard != null && repeatSession == session && guard.Renew() &&
                grantSession == session && owned.ContainsKey(grants) && Read(grants).SequenceEqual(owned[grants]));
            if (String.IsNullOrWhiteSpace(body) || body.Length > 65536 ||
                !body.TrimStart().StartsWith("widget = {", StringComparison.Ordinal) ||
                !body.TrimEnd().EndsWith("}", StringComparison.Ordinal) ||
                body.Contains("ExecuteConsoleCommand") || body.Contains("window = {"))
                throw new ArgumentException("EU5 자동 지급 위젯을 확인하세요.");
            string pattern = @"GetScriptedGui\('(hs5_" + session + @"_(?:morale|(?:food|both)_[0-9]{1,6}))'\)";
            string definitions = Encoding.UTF8.GetString(owned[grants]);
            var calls = Regex.Matches(body, pattern);
            if (calls.Count == 0 || calls.Count != Regex.Matches(body, "GetScriptedGui").Count ||
                calls.Cast<Match>().Any(call => !definitions.Contains("\n" + call.Groups[1].Value + " = {\n")))
                throw new ArgumentException("EU5 자동 지급 세션을 확인하세요.");

            CheckPath(repeatWindow);
            byte[] previous;
            if (owned.TryGetValue(repeatWindow, out previous))
                Require(WindowTicket(previous, RepeatMark) == session && Read(repeatWindow).SequenceEqual(previous));
            else if (!Directory.Exists(Path.GetDirectoryName(repeatWindow)) ||
                File.Exists(repeatWindow) || Directory.Exists(repeatWindow))
                throw new InvalidOperationException("EU5 자동 지급용 임시 창 경로를 사용할 수 없습니다.");
            byte[] next = WithChild(Path.Combine(Path.GetDirectoryName(window), AudioFile),
                repeatSourceHash, RepeatMark + session, body);
            if (next == null || next.Length > 1024 * 1024)
                throw new InvalidOperationException("EU5 자동 지급용 원본 창 버전을 확인하세요.");
            if (previous != null && previous.SequenceEqual(next)) return;
            Require(guard.Renew());
            Replace(repeatWindow, previous, next);
            owned[repeatWindow] = next;
            Require(guard.Renew());
        }

        internal IDisposable StartWindow(Eu5Widget widget, string attemptedTicket)
        {
            Require(!disposed && owned.ContainsKey(window) && Read(window).SequenceEqual(owned[window]));
            string gui = Path.GetDirectoryName(window);
            string content = Directory.GetParent(gui).Parent.FullName;
            string path = WindowPath(content);
            CheckPath(path);
            if (!Directory.Exists(Path.GetDirectoryName(path)) || File.Exists(path) || Directory.Exists(path))
                return null;
            byte[] next = WindowBytes(Path.Combine(gui, AudioFile), widget, attemptedTicket);
            if (next == null) return null;
            var guard = new Eu5WindowGuard(path, attemptedTicket, Hash(next));
            try
            {
                // Create-only even if another writer appeared during startup.
                CheckPath(path);
                Replace(path, null, next);
                return guard;
            }
            catch { guard.Dispose(); throw; }
        }

        static string WindowTicket(byte[] bytes, string marker)
        {
            if (!Ours(bytes)) return null;
            string text = Encoding.UTF8.GetString(bytes).Substring(Prefix.Length + 65);
            var match = Regex.Match(text, @"\A" + Regex.Escape(marker) + @"([a-f0-9]{32})\n");
            return match.Success ? match.Groups[1].Value : null;
        }

        // A power loss can bypass both normal disposal and the guard. Only
        // attempt recovery under the process lease, after verifying ownership.
        internal static void RecoverWindow(string content)
        {
            string path = WindowPath(content);
            if (!File.Exists(path)) return;
            try
            {
                byte[] bytes = Read(path);
                foreach (string marker in new[] { StartupMark, RepeatMark })
                {
                    string ticket = WindowTicket(bytes, marker);
                    if (ticket == null) continue;
                    RemoveWindow(path, ticket, Hash(bytes), marker);
                    return;
                }
            }
            catch (InvalidDataException) { }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
        }

        // The child may remove only the exact, self-stamped file for this
        // handshake. In particular, a mod or update replacing it is preserved.
        internal static void RemoveWindow(string path, string ticket, string hash)
        {
            RemoveWindow(path, ticket, hash, StartupMark);
        }

        static void ExpireRepeatWindow(string path, string session)
        {
            if (!File.Exists(path)) return;
            byte[] bytes = Read(path);
            if (WindowTicket(bytes, RepeatMark) == session)
                RemoveWindow(path, session, Hash(bytes), RepeatMark);
        }

        static void RemoveWindow(string path, string ticket, string hash, string marker)
        {
            Eu5Widget.CheckTicket(ticket);
            Require(!String.IsNullOrEmpty(hash) && hash.Length == 64);
            CheckPath(path);
            Require(String.Equals(path, Path.GetFullPath(path), StringComparison.OrdinalIgnoreCase) &&
                path.EndsWith(Path.DirectorySeparatorChar + WindowPath("game"), StringComparison.OrdinalIgnoreCase));
            DeleteChecked(path, bytes => Hash(bytes) == hash && WindowTicket(bytes, marker) == ticket);
        }

        static void DeleteChecked(string path, Func<byte[], bool> matches)
        {
            CheckPath(path);
            if (!File.Exists(path)) return;
            // Verify and delete through one handle. A replaced file cannot
            // be removed by racing a second path lookup after verification.
            using (var stream = new FileStream(path, FileMode.Open, FileSystemRights.Read | FileSystemRights.Delete,
                FileShare.Read, 4096, FileOptions.None))
            {
                Require(stream.Length <= 1024 * 1024);
                byte[] bytes = new BinaryReader(stream).ReadBytes((int)stream.Length);
                Require(bytes.Length == stream.Length && matches(bytes));
                byte delete = 1;
                const int FileDispositionInfo = 4;
                if (!SetFileInformationByHandle(stream.SafeFileHandle, FileDispositionInfo, ref delete, 1))
                    throw new IOException("EU5 임시 파일을 정리할 수 없습니다.", Marshal.GetHRForLastWin32Error());
            }
        }
    }

    // DeleteOnClose prevents this game's reader from opening the file.
    // Instead a worker waits on the parent's pipe only for the initial
    // handshake. EOF on a crash and a bounded timeout both retire the file.
    internal sealed class Eu5WindowGuard : IDisposable
    {
        internal const string Mode = "--eu5-window-guard";
        readonly string path, ticket, hash;
        Process worker;

        internal Eu5WindowGuard(string path, string ticket, string hash)
        {
            this.path = path;
            this.ticket = ticket;
            this.hash = hash;
            worker = Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, Mode) {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
                RedirectStandardOutput = true, RedirectStandardError = true
            });
            try
            {
                var input = worker.StandardInput;
                input.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(path)));
                input.WriteLine(ticket);
                input.WriteLine(hash);
                input.Flush();
                var ready = worker.StandardOutput.ReadLineAsync();
                if (!ready.Wait(4000) || ready.Result != "ready")
                    throw new IOException("EU5 임시 창 정리를 준비하지 못했습니다.");
            }
            catch
            {
                worker.StandardInput.Dispose();
                worker.Dispose();
                throw;
            }
        }

        internal static int WaitForCleanup()
        {
            try
            {
                string path = Encoding.UTF8.GetString(Convert.FromBase64String(Console.ReadLine()));
                string ticket = Console.ReadLine(), hash = Console.ReadLine();
                Eu5Widget.CheckTicket(ticket);
                Console.WriteLine("ready");
                Console.Out.Flush();
                try { Task.Run(() => Console.ReadLine()).Wait(15000); }
                finally
                {
                    for (int attempt = 0; ; ++attempt)
                    {
                        try { Eu5LinkFiles.RemoveWindow(path, ticket, hash); break; }
                        catch (InvalidDataException) { throw; }
                        catch (IOException) { if (attempt >= 8) throw; }
                        catch (UnauthorizedAccessException) { if (attempt >= 8) throw; }
                        Thread.Sleep(100);
                    }
                }
                return 0;
            }
            catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
        }

        public void Dispose()
        {
            if (worker == null) return;
            try
            {
                try { worker.StandardInput.Close(); }
                catch (IOException) { }
                if (!worker.WaitForExit(1600) || worker.ExitCode != 0 || File.Exists(path))
                    Eu5LinkFiles.RemoveWindow(path, ticket, hash);
            }
            finally { worker.Dispose(); worker = null; }
        }
    }
}
