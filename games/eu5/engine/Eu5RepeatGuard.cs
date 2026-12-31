using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;

namespace HEXSHIFT.Engine.Eu5
{
    // Only active while a repeat is armed. The waiting process touches no
    // game process, log or file during play. If the engine exits, hangs or
    // is suspended, it retires this session's repeat states exactly once.
    internal sealed class Eu5RepeatGuard : IDisposable
    {
        const int TimeoutMs = 12000;
        const int RenewMs = 3000;
        internal const string Mode = "--eu5-repeat-guard";
        readonly EventWaitHandle renew, stop;
        readonly Stopwatch clock = new Stopwatch();
        Process worker;

        static string Name(string token)
        {
            Eu5Widget.CheckTicket(token);
            return @"Local\HEXSHIFT.EU5.Repeat." + token;
        }

        internal Eu5RepeatGuard(string path, string session)
        {
            string token = Eu5Widget.Ticket(), name = Name(token);
            renew = new EventWaitHandle(false, EventResetMode.AutoReset, name + ".renew");
            try
            {
                stop = new EventWaitHandle(false, EventResetMode.ManualReset, name + ".stop");
                var start = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, Mode) {
                    UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
                };
                worker = Process.Start(start);
                using (var input = worker.StandardInput)
                {
                    input.WriteLine(token);
                    input.WriteLine(session);
                    input.WriteLine(Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(path)));
                }
                var ready = worker.StandardOutput.ReadLineAsync();
                if (!ready.Wait(4000) || ready.Result != "ready")
                    throw new IOException("자동 지급 보호를 시작할 수 없습니다.");
                clock.Start();
            }
            catch { Dispose(); throw; }
        }

        internal bool Renew()
        {
            if (worker == null || worker.HasExited || clock.ElapsedMilliseconds >= TimeoutMs)
                return false;
            if (clock.ElapsedMilliseconds >= RenewMs)
            {
                renew.Set();
                clock.Restart();
            }
            return true;
        }

        internal static int WaitForExpiry()
        {
            try
            {
                string name = Name(Console.ReadLine());
                string session = Console.ReadLine();
                Eu5Widget.CheckTicket(session);
                string path = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(Console.ReadLine()));
                Eu5LinkFiles.CheckRepeatPath(path);
                using (var cancel = EventWaitHandle.OpenExisting(name + ".stop"))
                using (var keep = EventWaitHandle.OpenExisting(name + ".renew"))
                {
                    var handles = new WaitHandle[] { cancel, keep };
                    Console.WriteLine("ready");
                    int wake;
                    do { wake = WaitHandle.WaitAny(handles, TimeoutMs); } while (wake == 1);
                    if (wake == WaitHandle.WaitTimeout)
                    {
                        // A short-lived antivirus or EU5 read lock must not
                        // turn a missed renewal into an unbounded grant.
                        int delay = 100;
                        while (!cancel.WaitOne(0))
                        {
                            try { Eu5LinkFiles.Expire(path, session); break; }
                            catch (InvalidDataException) { throw; }
                            catch (IOException) { }
                            catch (UnauthorizedAccessException) { }
                            if (cancel.WaitOne(delay)) break;
                            delay = Math.Min(delay * 2, 2000);
                        }
                    }
                }
                return 0;
            }
            catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
        }

        public void Dispose() { Close(true); }

        internal void Close(bool disarmed)
        {
            if (stop != null)
            {
                if (disarmed) stop.Set();
                stop.Dispose();
            }
            renew.Dispose();
            if (worker != null)
            {
                if (disarmed) worker.WaitForExit(1500);
                worker.Dispose();
                worker = null;
            }
        }
    }
}
