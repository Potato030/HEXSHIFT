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
        Process selected;
        int sessionPid;
        long sessionTicks;
        string sessionPath;
        bool sessionEstablished;
        SessionRecovery recovery;
        readonly Queue<long> recoveryAttempts = new Queue<long>();
        CancellationTokenSource connectCancellation;
        async Task SelectGame(string id)
        {
            if (!catalog.games.ContainsKey(id))
                throw new ArgumentException("지원하지 않는 게임입니다.");
            if (recovery != null && scanning) await CancelAndDetach();
            RequireIdle();
            if (Active.Connected) await CancelAndDetach();
            else Detach();
            game = id;
            message = "";
            settings.Offline = !Spec.confirmSolo;
            RefreshProcess();
        }

        async Task SetPath(string id, string raw)
        {
            GameSpec spec;
            if (!catalog.games.TryGetValue(id, out spec))
                throw new ArgumentException("지원하지 않는 게임입니다.");
            var path = Path.GetFullPath(raw);
            if (!File.Exists(path) || !String.Equals(Path.GetFileName(path), Path.GetFileName(spec.executable), StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("올바른 게임 실행 파일을 선택하세요.");
            if (id == game && recovery != null && scanning) await CancelAndDetach();
            RequireIdle();
            if (id == game)
            {
                if (Active.Connected) await CancelAndDetach();
                else Detach();
            }
            settings.AssignPath(id, spec, path);
            Save();
            RefreshProcess();
        }

        void Discover()
        {
            var roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Steam")
            };
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey("Software\\Valve\\Steam"))
                {
                    if (key != null && key.GetValue("SteamPath") is string)
                        roots.Add((string)key.GetValue("SteamPath"));
                }
            }
            catch
            {
            }

            SteamLibraries.Expand(roots, Log);

            foreach (string path in roots)
                foreach (var entry in catalog.games)
                {
                    var spec = entry.Value;
                    try
                    {
                        var exe = Path.Combine(path, "steamapps", "common", spec.installDir, spec.executable.Replace('/', '\\'));
                        if (!File.Exists(settings.PathFor(entry.Key, spec)) && File.Exists(exe))
                            settings.AssignPath(entry.Key, spec, exe);
                    }
                    catch (ArgumentException error) { Log("Steam path: " + error.Message); }
                }

            if (settingsFile.Blocked) return;
            try { Save(); }
            catch (IOException error) { Log("Discovery save: " + error.Message); }
            catch (UnauthorizedAccessException error) { Log("Discovery save: " + error.Message); }
        }

        // A Play request needs to distinguish "not running" from an ambiguous
        // or inaccessible process. Only the former is safe to launch.
        string RefreshProcess()
        {
            if (fixture)
            {
                status = "테스트 모드 · 게임 프로세스 접근 안 함";
                return null;
            }

            try
            {
                string path = settings.PathFor(game, Spec);
                var matches = new List<Process>();
                bool unverified = false;
                var name = Path.GetFileNameWithoutExtension(Spec.executable);
                foreach (var candidate in Process.GetProcessesByName(name))
                {
                    try
                    {
                        if (String.Equals(candidate.MainModule.FileName, path, StringComparison.OrdinalIgnoreCase))
                            matches.Add(candidate);
                        else
                        {
                            unverified = true;
                            candidate.Dispose();
                        }
                    }
                    catch
                    {
                        unverified = true;
                        candidate.Dispose();
                    }
                }

                if (matches.Count != 1)
                {
                    foreach (var p in matches)
                        p.Dispose();
                    InvalidateConnection();
                    if (!busy && !scanning && Active.Connected)
                        Detach();
                    if (!busy && !scanning) Active.CancelPreparation();
                    if (selected != null)
                        selected.Dispose();
                    selected = null;
                    string problem = matches.Count > 1 ? "여러 게임 프로세스 감지 · 하나만 실행하세요" :
                        unverified ? "실행 중인 게임의 경로와 권한을 확인하세요." : null;
                    status = problem ?? (File.Exists(path) ? "게임 실행 전" : "실행 파일 미등록");
                    UnregisterKeys();
                    return problem;
                }

                var found = matches[0];
                long stamp = found.StartTime.ToUniversalTime().Ticks;
                if (selected != null)
                    selected.Dispose();
                selected = found;
                if ((recovery != null && (!settings.Offline || !recovery.Matches(game, found.Id, stamp, path))) ||
                    (sessionPid != 0 && (sessionPid != found.Id || sessionTicks != stamp ||
                        !String.Equals(sessionPath, path, StringComparison.OrdinalIgnoreCase))))
                {
                    InvalidateConnection();
                    if (!busy && !scanning) Detach();
                }
                else if (Active.Connected && !busy && !scanning && !draining)
                {
                    try { Active.Check(); }
                    catch (Exception error) { SuspendSession(error); }
                }

                status = recovery != null ? "게임 재연결 중…" : scanning ? "게임 연결 중…" : Active.Status;
                RegisterKeys();
                return null;
            }
            catch (Exception e)
            {
                InvalidateConnection();
                if (!busy && !scanning)
                    Detach();
                status = "프로세스 확인 실패";
                message = e.Message;
                return status;
            }
        }

        async Task Connect(int expectedProcess = 0)
        {
            if (fixture)
                throw new InvalidOperationException("테스트 모드에서는 게임에 연결하지 않습니다.");
            string problem = RefreshProcess();
            if (problem != null) throw new InvalidOperationException(problem);
            if (!SupportsTraining)
                throw new InvalidOperationException("연결 기능은 준비 중입니다.");
            if (!settings.Offline)
                throw new InvalidOperationException("연결 확인이 필요합니다.");
            if (selected == null)
                throw new InvalidOperationException("연결할 게임을 먼저 실행하세요.");
            if (expectedProcess != 0 && selected.Id != expectedProcess)
                throw new InvalidOperationException("게임이 변경되었습니다. 다시 연결하세요.");
            if (recovery != null)
                throw new InvalidOperationException("게임 재연결 중입니다.");
            if (Active.Connected)
                return;

            recoveryAttempts.Clear();
            var token = BeginConnection();
            try
            {
                await OpenSession(token);
            }
            catch (InvalidOperationException error)
            {
                // While waiting for a country keep only the inert startup
                // widget, never the process handle or a pending action.
                Detach(expectedProcess != 0 && Active.CanWaitForGame(error) &&
                    !connectCancellation.IsCancellationRequested);
                throw;
            }
            catch
            {
                Detach();
                throw;
            }
            finally { EndConnection(); }

            if (!Active.Connected)
                throw new InvalidOperationException("게임이 변경되었습니다. 다시 연결하세요.");
            sessionEstablished = true;
            message = String.IsNullOrWhiteSpace(Active.Country) ? "" : Active.Country + " · 직접 연결";
        }

        async Task RetryLink(string expectedGame, decimal expectedPid, string expectedCountry)
        {
            RequireIdle();
            if (fixture || !settings.Offline || !SupportsTraining || !sessionEstablished ||
                String.IsNullOrEmpty(expectedCountry) || game != expectedGame || sessionPid != expectedPid ||
                Active.Country != expectedCountry || RefreshProcess() != null || !sessionEstablished ||
                !Active.Connected || Active.Country != expectedCountry || !Active.CanRetryLink)
                throw new InvalidOperationException("현재 연결된 게임과 국가를 확인하세요.");

            // Retrying an optional channel cannot start a new game or
            // replace a healthy base session on failure or cancellation.
            var token = BeginConnection();
            try
            {
                await Active.RetryLink(token);
                token.ThrowIfCancellationRequested();
            }
            finally { EndConnection(); }
            if (!sessionEstablished || !Active.Connected || Active.Country != expectedCountry)
                throw new InvalidOperationException("게임 상태가 변경되었습니다.");
        }

        CancellationToken BeginConnection()
        {
            scanning = true;
            connectCancellation = new CancellationTokenSource();
            UnregisterKeys();
            EmitState();
            return connectCancellation.Token;
        }

        async Task OpenSession(CancellationToken token)
        {
            sessionPid = selected.Id;
            sessionTicks = selected.StartTime.ToUniversalTime().Ticks;
            sessionPath = settings.PathFor(game, Spec);
            using (var process = Process.GetProcessById(sessionPid))
            {
                if (process.StartTime.ToUniversalTime().Ticks != sessionTicks ||
                    !String.Equals(process.MainModule.FileName, sessionPath, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("실행 중인 게임이 변경되었습니다.");
                await Active.Connect(process, sessionPath, token);
                token.ThrowIfCancellationRequested();
            }
        }

        void EndConnection()
        {
            scanning = false;
            connectCancellation.Dispose();
            connectCancellation = null;
            RefreshProcess();
        }

        void InvalidateConnection()
        {
            recovery = null;
            if (connectCancellation != null) connectCancellation.Cancel();
        }

        void Detach(bool keepPreparation = false)
        {
            UnregisterKeys();
            InvalidateConnection();
            sessionEstablished = false;
            Active.Disconnect();
            if (!keepPreparation) Active.CancelPreparation();
            message = "";
            sessionPid = 0;
            sessionTicks = 0;
            sessionPath = null;
        }

        Task pendingDetach;
        Task CancelAndDetach()
        {
            if (pendingDetach == null || pendingDetach.IsCompleted)
                pendingDetach = DrainSession();
            return pendingDetach;
        }

        async Task DrainSession()
        {
            draining = true;
            try
            {
                var elapsed = Stopwatch.StartNew();
                InvalidateConnection();
                Active.Cancel();
                UnregisterKeys();
                while (busy || scanning)
                {
                    // Native requests may already be in progress for 30 s.
                    // Never dispose their session while the task is running.
                    if (elapsed.ElapsedMilliseconds >= 40000)
                        throw new TimeoutException("게임 응답을 기다리고 있습니다. 잠시 후 다시 종료하세요.");
                    await Task.Delay(25);
                }
                if (Active.Connected)
                    await Active.BeforeDisconnect();
                Detach();
                RefreshProcess();
            }
            finally
            {
                draining = false;
            }
        }
    }
}
