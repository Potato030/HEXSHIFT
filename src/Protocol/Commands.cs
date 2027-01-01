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
        static string Str(Dictionary<string, object> p, string key, string fallback = "")
        {
            object v;
            return p.TryGetValue(key, out v) ? Convert.ToString(v, CultureInfo.InvariantCulture) : fallback;
        }

        static bool Bool(Dictionary<string, object> p, string key, bool fallback = false)
        {
            object v;
            return p.TryGetValue(key, out v) ? Convert.ToBoolean(v, CultureInfo.InvariantCulture) : fallback;
        }

        static decimal Num(Dictionary<string, object> p, string key)
        {
            object v;
            if (!p.TryGetValue(key, out v))
                throw new ArgumentException("필수 값 누락: " + key);
            return Convert.ToDecimal(v, CultureInfo.InvariantCulture);
        }

        void RequireIdle()
        {
            if (busy || scanning || draining)
                throw new InvalidOperationException("다른 작업을 처리 중입니다.");
        }

        Feature Find(Dictionary<string, object> p)
        {
            string id = Str(p, "id");
            var f = features.FirstOrDefault(x => x.game == game && x.id == id);
            if (f == null)
                throw new ArgumentException("알 수 없는 기능입니다.");
            return f;
        }

        async Task Dispatch(Dictionary<string, object> request)
        {
            object id;
            request.TryGetValue("id", out id);
            bool signing = false;
            try
            {
                string method = Str(request, "method");
                signing = method == "modeSign";
                if (shuttingDown)
                    throw new InvalidOperationException("종료 중입니다.");
                object raw;
                var p = request.TryGetValue("params", out raw) ? raw as Dictionary<string, object> : null;
                p = p ?? new Dictionary<string, object>();
                if (signing)
                {
                    var reply = await Task.Run(() => ModeKeys.Sign(fixture, p));
                    Write(new { id, ok = true, result = reply });
                    return;
                }
                CheckSettingsAccess(method);
                object result = null;
                switch (method)
                {
                    case "snapshot":
                        stateFeed.Reset();
                        result = Snapshot();
                        break;
                    case "checkGameProcess":
                    {
                        RequireIdle();
                        if (Str(p, "game") != game)
                            throw new InvalidOperationException("선택한 게임을 확인하세요.");
                        var problem = RefreshProcess();
                        if (problem != null)
                            throw new InvalidOperationException(problem);
                        break;
                    }
                    case "prepareGameLaunch":
                    {
                        RequireIdle();
                        if (fixture || Str(p, "game") != game || !SupportsTraining || !Spec.assistedLaunch ||
                            Active.Connected || RefreshProcess() != null || selected != null)
                            throw new InvalidOperationException("게임 실행 상태를 다시 확인하세요.");
                        result = new { args = Active.PrepareLaunch() };
                        break;
                    }
                    case "prepareSaveFolder":
                    {
                        RequireIdle();
                        if (fixture || Str(p, "game") != game || !SupportsTraining || !Spec.assistedLaunch ||
                            String.IsNullOrEmpty(Spec.saveExtension))
                            throw new InvalidOperationException("선택한 게임을 확인하세요.");
                        result = new { folder = Active.PrepareSaveFolder() };
                        break;
                    }
                    case "selectGame":
                        await SelectGame(Str(p, "game"));
                        break;
                    case "connect":
                        if (scanning)
                        {
                            connectCancellation.Cancel();
                            break;
                        }

                        RequireIdle();
                        settings.Offline = Bool(p, "offline", settings.Offline);
                        await Connect();
                        break;
                    case "retryLink":
                        await RetryLink(Str(p, "game"), Num(p, "processId"), Str(p, "country"));
                        break;
                    case "connectWhenReady":
                    {
                        RequireIdle();
                        int expected = (int)Num(p, "processId");
                        if (fixture || !settings.Offline || Str(p, "game") != game || !SupportsTraining || expected <= 0 || selected == null || expected != selected.Id)
                            throw new InvalidOperationException("선택한 게임을 확인하세요.");
                        try
                        {
                            await Connect(expected);
                        }
                        catch (InvalidOperationException wait)
                        {
                            if (!Active.CanWaitForGame(wait))
                                throw;
                            result = new
                            {
                                waiting = true
                            };
                        }

                        break;
                    }

                    case "disconnect":
                        await CancelAndDetach();
                        break;
                    case "setGamePath":
                        await SetPath(Str(p, "game"), Str(p, "path"));
                        break;
                    case "setValue":
                        if (Str(p, "game", game) != game)
                            throw new ArgumentException("현재 게임을 확인하세요.");
                        SetValue(Find(p), Num(p, "value"));
                        break;
                    case "setTarget":
                        RequireIdle();
                        var choice = Find(p);
                        decimal index = Num(p, "index");
                        if (Str(p, "game") != game || !SupportsTraining || choice.mode != "external" || choice.targets == null ||
                            decimal.Truncate(index) != index || index < 0 || index >= choice.targets.Length)
                            throw new ArgumentException("적용 대상을 확인하세요.");
                        if (choice.kind == "modifier" && index != choice.targetIndex && Active.Enabled(choice))
                            throw new InvalidOperationException("보정을 끈 후 적용 대상을 변경하세요.");
                        choice.targetIndex = (int)index;
                        break;
                    case "apply":
                        await Apply(Find(p), true);
                        break;
                    case "setEnabled":
                        var toggle = Find(p);
                        if (!Persistent(toggle))
                            throw new ArgumentException("켜짐/꺼짐 기능이 아닙니다.");
                        if (p.ContainsKey("value")) await AdjustEnabled(toggle, p);
                        else await Apply(toggle, Bool(p, "enabled"));
                        break;
                    case "setHotkey":
                        SetHotkey(Find(p), p);
                        break;
                    case "setModeSave":
                        SetModeSave(p);
                        break;
                    case "restoreSavedMode":
                    case "restorePresetMode":
                        await RestoreSavedMode(Find(p), p, method == "restorePresetMode");
                        break;
                    case "setGameHotkeys":
                        if (Str(p, "game") != game || !p.ContainsKey("enabled") || !(p["enabled"] is bool))
                            throw new ArgumentException("현재 게임의 단축키 설정을 확인하세요.");
                        settings.MutedHotkeys.RemoveAll(x => x == game);
                        if (!Bool(p, "enabled"))
                            settings.MutedHotkeys.Add(game);
                        UnregisterKeys();
                        Save();
                        break;
                    case "resetGameSettings":
                        ResetGameSettings(p);
                        break;
                    case "setPreferences":
                        await SetPreferences(p);
                        break;
                    case "setPinned":
                        var pin = Find(p);
                        string key = pin.game + ":" + pin.id;
                        settings.Pins.Remove(key);
                        if (Bool(p, "pinned"))
                            settings.Pins.Add(key);
                        Save();
                        break;
                    case "diagnostics":
                        RequireIdle();
                        if (!Spec.diagnostics || !Active.Connected)
                            throw new InvalidOperationException("게임에 먼저 연결하세요.");
                        result = new
                        {
                            path = await Active.Diagnostics()
                        };
                        break;
                    case "shutdown":
                        await Shutdown();
                        Write(new { id, ok = true, result = (object)null });
                        return;
                    default:
                        throw new ArgumentException("지원하지 않는 요청: " + method);
                }

                if (result == null)
                    result = Snapshot();
                Write(new { id, ok = true, result });
                EmitState();
            }
            catch (Exception e)
            {
                if (signing)
                {
                    // Never send payloads or provider details to notices or logs.
                    Write(new { id, ok = false, error = "모드 파일에 서명할 수 없습니다." });
                    return;
                }
                if (Str(request, "method") != "connectWhenReady")
                    Notice("적용 안 됨", e.Message, true);
                Write(new { id, ok = false, error = e.Message });
                EmitState();
            }
        }
    }
}
