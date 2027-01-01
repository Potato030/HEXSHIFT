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
    sealed partial class EngineHost : ApplicationContext
    {
        readonly string root, data;
        readonly bool fixture;
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly object outputLock = new object ();
        readonly StateFeed stateFeed = new StateFeed();
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer
        {
            Interval = 750
        };
        readonly Control dispatcher = new Control();
        readonly GameCatalog catalog;
        List<Feature> features
        {
            get
            {
                return catalog.Features;
            }
        }

        GameSpec Spec
        {
            get
            {
                return catalog.games[game];
            }
        }

        GameModule Active
        {
            get
            {
                return catalog.Modules[game];
            }
        }

        bool SupportsTraining
        {
            get
            {
                return Spec.kind == "trainer";
            }
        }

        bool busy
        {
            get
            {
                return Active.Busy;
            }
        }

        string game, message = "", status = "연결 대기";
        bool scanning, shuttingDown, disposed, draining, outputClosed;
        public EngineHost(string root, string data, bool fixture)
        {
            this.root = root;
            this.data = data;
            this.fixture = fixture;
            Directory.CreateDirectory(data);
            catalog = GameCatalog.Load(root, data, Notice, Log, EmitState);
            game = catalog.defaultGame;
            LoadSettings();
            dispatcher.CreateControl();
            keysWindow = new HotkeyWindow(OnHotkey, PadInput);
            timer.Tick += async (s, e) =>
            {
                try
                {
                    if (settingsFile.Blocked && keyClock.ElapsedMilliseconds >= nextSettingsRead)
                        RetrySettings();
                    RefreshProcess();
                    if (!fixture && !busy && !scanning && !draining && !shuttingDown)
                    {
                        if (recovery != null) await ResumeAfterLoad(keyClock.ElapsedMilliseconds);
                        else if (Active.Connected) await Active.Poll();
                    }
                    EmitState();
                }
                catch (Exception ex)
                {
                    Notice("상태 확인 실패", ex.Message, true);
                }
            };
        }

        public void Start()
        {
            if (!fixture)
            {
                Discover();
                holdTimer.Tick += OnHoldTick;
                holdTimer.Start();
            }

            RefreshProcess();
            timer.Start();
            EmitState();
            Task.Run(() => ReadInput());
        }

        void ReadInput()
        {
            try
            {
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    if (line.Length > 65536)
                    {
                        Write(new { id = (object)null, ok = false, error = "요청이 너무 큽니다." });
                        continue;
                    }

                    Dictionary<string, object> request;
                    try
                    {
                        request = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(line);
                        if (request == null)
                            throw new ArgumentException("빈 요청입니다.");
                    }
                    catch
                    {
                        Write(new { id = (object)null, ok = false, error = "잘못된 JSON 요청입니다." });
                        continue;
                    }

                    dispatcher.BeginInvoke(new Action(async () => await Dispatch(request)));
                }
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e.Message);
            }
            finally
            {
                try
                {
                    dispatcher.BeginInvoke(new Action(CloseAfterPipeLoss));
                }
                catch
                {
                }
            }
        }

        void Write(object value)
        {
            lock (outputLock)
            {
                if (outputClosed)
                    return;
                try
                {
                    Console.WriteLine(new JavaScriptSerializer().Serialize(value));
                    Console.Out.Flush();
                }
                catch (IOException)
                {
                    outputClosed = true;
                    try
                    {
                        dispatcher.BeginInvoke(new Action(CloseAfterPipeLoss));
                    }
                    catch
                    {
                    }
                }
            }
        }

        void EmitState()
        {
            if (!shuttingDown)
                Write(stateFeed.Next(Snapshot()));
        }

        void Notice(string heading, string text, bool error)
        {
            message = heading + " · " + text;
            Write(new { @event = "notice", data = new { heading, message = text, error } });
        }

        void Log(string text)
        {
            LocalLog.Append(data, "errors.log", text);
        }

        async void CloseAfterPipeLoss()
        {
            try { await Shutdown(); return; }
            catch (Exception error) { Log("Shutdown: " + error.Message); }
            // No desktop remains to handle input. Do not resume polling or
            // dispose the session while an outstanding action is finishing.
            shuttingDown = true;
            timer.Stop();
            holdTimer.Stop();
            while (busy || scanning) await Task.Delay(250);
            if (!disposed) ExitThread();
        }

        async Task Shutdown()
        {
            if (shuttingDown)
                return;
            shuttingDown = true;
            timer.Stop();
            holdTimer.Stop();
            heldKey.Stop();
            try { await CancelAndDetach(); }
            catch
            {
                shuttingDown = false;
                timer.Start();
                if (!fixture) holdTimer.Start();
                throw;
            }
            try
            {
                if (!settingsFile.Blocked) Save();
            }
            catch (Exception e)
            {
                Log("Save: " + e);
            }

            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed)
            {
                disposed = true;
                timer.Dispose();
                holdTimer.Dispose();
                heldKey.Stop();
                UnregisterKeys();
                InvalidateConnection();
                foreach (var module in catalog.Modules.Values)
                    module.Dispose();
                if (selected != null)
                    selected.Dispose();
                keysWindow.Dispose();
                dispatcher.Dispose();
            }

            base.Dispose(disposing);
        }
    }
}
