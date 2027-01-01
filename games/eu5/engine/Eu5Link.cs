using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace HEXSHIFT.Engine.Eu5
{
    internal sealed class Eu5Link : IDisposable
    {
        internal sealed class NeedsPause : InvalidOperationException
        {
            internal NeedsPause() : base("게임을 일시정지한 뒤 적용하세요.") { }
        }

        readonly Eu5LinkFiles files;
        readonly Eu5Widget widget;
        readonly string tag;
        readonly Action validate;
        readonly HashSet<string> touched = new HashSet<string>(StringComparer.Ordinal);
        string helloTicket;
        bool disposed;
        internal bool Morale { get; private set; }
        internal decimal Food { get; private set; }
        internal bool Stale { get; private set; }
        internal bool MovementAvailable { get { return files.MovementAvailable; } }
        long siteOffset;
        bool WatchingCountry { get { return touched.Contains(Eu5LocalCap.Tracking) || touched.Any(Eu5Bonus.ById.ContainsKey); } }

        Eu5Link(Eu5LinkFiles folder, string country, Action validateCountry)
        {
            files = folder;
            tag = country;
            widget = new Eu5Widget(country);
            validate = validateCountry;
        }

        internal static async Task<Eu5Link> Connect(Eu5LinkFiles folder, string country, Action validate, CancellationToken cancellation)
        {
            // Let the game finish registering the inert widget. A running
            // session may already have the same named window from an earlier Play.
            await Task.Delay(1350, cancellation);
            var result = new Eu5Link(folder, country, validate);
            await result.OpenWindow(cancellation);
            return result;
        }

        async Task OpenWindow(CancellationToken token)
        {
            bool first = true;
            await Handshake(async () => {
                if (first)
                {
                    first = false;
                    await Send("hello", 0, token);
                    return;
                }
                // A cold Steam session has no registered window. Start an
                // inert one, then issue a fresh read-only challenge on a
                // later reload. EU5 rejects nested console commands.
                validate();
                using (var startup = files.StartWindow(widget, helloTicket))
                {
                    await Task.Delay(startup == null ? 350 : 2200, token);
                    validate();
                    await Send("hello", 0, token);
                }
            }, token);
            Stale = false;
        }

        // Only the read-only hello can be repeated. A missing acknowledgement
        // for a player action never proves that the action did not run.
        internal static async Task Handshake(Func<Task> hello, CancellationToken cancellation)
        {
            cancellation.ThrowIfCancellationRequested();
            try { await hello(); return; }
            catch (TimeoutException) { cancellation.ThrowIfCancellationRequested(); }
            await hello();
        }

        static MatchCollection Replies(string tail, string ticket)
        {
            Eu5Widget.CheckTicket(ticket);
            string file = Regex.Escape(Eu5LinkFiles.RunFile(ticket));
            string pattern = @"(?m)^\[[^\r\n]*?\]\[jomini_effect_impl\.cpp:\d+\]: " +
                @"(?<source>run/" + file + @"|):\d+: HX5_" + ticket + @"_([a-z0-9_]+)\r?\n";
            return Regex.Matches(tail, pattern);
        }

        // The session's cleanup file serves both the site watcher and country
        // changes. Its receipts may repeat after manual reactivation.
        internal static string ParseCleanup(string tail, string ticket, bool site)
        {
            string result = null;
            foreach (Match row in Replies(tail, ticket))
            {
                if (row.Groups["source"].Length == 0) continue;
                string code = row.Groups[1].Value;
                if (site ? (code == "site_lost" || code == "site_retained") :
                           (code == "retired" || code == "retained")) result = code;
            }
            return result;
        }

        internal static string Parse(string tail, string ticket, string result = null)
        {
            foreach (Match row in Replies(tail, ticket))
            {
                string code = row.Groups[1].Value;
                if (code == "tick" || code == "alive") continue;
                bool inline = code == "pause" || code == "select" || code == "select_location" ||
                    code == "location_changed" || code.StartsWith("pick_", StringComparison.Ordinal);
                if (inline != (row.Groups["source"].Length == 0)) continue;
                if (result != null) throw new InvalidDataException("중복된 EU5 응답을 받았습니다.");
                result = code;
            }
            return result;
        }

        static string Expected(string operation, decimal value)
        {
            if (Eu5OneShot.ById.ContainsKey(operation)) return "applied";
            switch (operation)
            {
                case "hello": return "ready";
                case "pick_location": return "scanned";
                case "configure": return "configured";
                case "release": return "released";
                case "stopped": return "off";
                case "B6": return "leaders";
                case "court_999": return "court";
                case "B8": return "goods";
                default: return Eu5Effects.IsStat(operation) && value == 0 ? "off" : "on";
            }
        }

        internal static void CheckReply(string operation, decimal value, string result)
        {
            if (result == Expected(operation, value)) return;
            switch (result)
            {
                case "at_limit": throw new InvalidOperationException("이미 상한에 도달했습니다.");
                case "unchanged": throw new InvalidOperationException("수치가 증가하거나 감소하지 않았습니다. 적용 조건을 확인하세요.");
                case "no_control": throw new InvalidOperationException("지배도를 회복할 수 있는 자국 지점이 없습니다.");
                case "select_location": throw new InvalidOperationException("게임 지도에서 지점을 눌러 상세창을 여세요.");
                case "location_changed": throw new InvalidOperationException("선택한 지점이 바뀌었습니다. 다시 적용하세요.");
                case "foreign_location": throw new InvalidOperationException("직접 소유하고 통제하는 자국 지점을 선택하세요.");
                case "no_control_cap": throw new InvalidOperationException("회복 가능한 지점이 없습니다. 상한이 0%인 곳은 최대 지배도 보정을 먼저 켜세요.");
                case "partial_control": throw new InvalidOperationException("일부 정복지의 지배도 변경을 확인하지 못했습니다. 재적용 전에 지배도를 확인하세요.");
                case "no_integration": throw new InvalidOperationException("현재 병합 중인 자국 지점이 없습니다.");
                case "no_institution": throw new InvalidOperationException("수도에 전파할 수 있는 제도가 없습니다.");
                case "no_rebel": throw new InvalidOperationException("진행 중인 자국 반란이 없습니다.");
                case "no_regiment": throw new InvalidOperationException("수치를 올릴 수 있는 자국 정규 연대가 없습니다.");
                case "no_estate": throw new InvalidOperationException("선택한 계층이 자국에 없습니다.");
                case "no_capital": throw new InvalidOperationException("자국이 통제하는 수도가 없습니다.");
                case "no_pop": throw new InvalidOperationException("수도에 만족도를 올릴 자국 주민이 없습니다.");
                case "no_person": throw new InvalidOperationException("자국에만 속하는 통치자 또는 후계자를 선택하세요.");
                case "pause": throw new NeedsPause();
                case "occupied": throw new InvalidOperationException("게임이 이미 사용 중인 보정입니다. 기존 효과를 유지했습니다.");
                case "invalid_goods":
                case "select": throw new InvalidOperationException("게임에서 재화 상세 화면을 열고 수량을 확인하세요.");
                case "shared": throw new InvalidOperationException("다른 국가가 이용하는 수도 시장에는 추가할 수 없습니다.");
                case "full": throw new InvalidOperationException("비어 있는 지휘관 자리가 없습니다.");
                case "partial": throw new InvalidOperationException("일부 지휘관을 배치하지 못했습니다. 게임에서 확인하세요.");
                case "range": throw new InvalidOperationException("입력한 값의 범위를 확인하세요.");
                default: throw new InvalidDataException("적용 결과를 확인하지 못했습니다. 게임 상태를 확인하세요.");
            }
        }

        async Task<string> Exchange(string action, decimal value, bool nextMorale, decimal nextFood,
            CancellationToken cancellation, string goods = null, int target = 0, Eu5Location location = null,
            string ticket = null, bool resumeClock = false)
        {
            ticket = ticket ?? Eu5Widget.Ticket();
            if (action == "hello") helloTicket = ticket;
            bool editingSite = Eu5LocalCap.Selected(action, target) && value > 0 && widget.ActiveSite != null;
            string script = action == "pick" ? null : Eu5Effects.Script(tag, ticket, action, value, goods, touched, target, widget.Session, location, editingSite);
            bool watch = action != "release" && ((Eu5Bonus.ById.ContainsKey(action) && value > 0) || WatchingCountry);
            string request = widget.Request(ticket, action, nextMorale, nextFood, files.Goods, goods, watch, location, resumeClock);
            cancellation.ThrowIfCancellationRequested();
            validate();
            // An unavailable optional definition file must not disconnect
            // the other features. A stop or detach never depends on it.
            if ((action == "A10" || action == "A11" || action == "configure") &&
                files.PrepareGrants(widget.Session, tag, nextFood))
            {
                // Do not coalesce the database change and its first widget
                // into the same EU5 reload. IsValid remains the readiness gate.
                await Task.Delay(400, cancellation);
                validate();
            }
            if (watch) files.ArmRetirement(tag, widget.Session);
            string reply = null;
            bool repeating = nextMorale || nextFood > 0;
            bool mount = repeating && Eu5Widget.ChangesClock(action);
            bool dispatched = false;
            using (var reader = new Eu5ReplyReader(files.Log, ticket, action == "hello"))
            {
                try
                {
                    try
                    {
                        if (repeating) files.ArmRepeats(widget.Session);
                        if (mount)
                        {
                            var site = action == "control_cap" ? location : widget.ActiveSite;
                            files.PrepareRepeatWindow(widget.Session, widget.RepeatBody(nextMorale, nextFood, ticket, site));
                        }
                        dispatched = true;
                        files.Write(ticket, script, request);
                        var clock = Stopwatch.StartNew();
                        // Keep an uncertain write eligible for cleanup. A confirmed
                        // rejection or disable must not affect a later game event.
                        bool localCap = Eu5LocalCap.Selected(action, target);
                        string tracked = localCap ? Eu5LocalCap.Tracking : action;
                        bool candidate = Eu5Effects.IsStat(action) && value != 0 && touched.Add(tracked);
                        // Never issue a second request when the outcome of the
                        // first one is unknown, including one-shot actions.
                        while (clock.ElapsedMilliseconds < 6000)
                        {
                            await Task.Delay(65, cancellation);
                            reply = reader.Read();
                            if (reply != null) break;
                        }
                        if (reply == null) throw reader.Timeout();
                        if (mount) widget.ClockTicket = ticket;
                        else if (!repeating) widget.ClockTicket = null;
                        if (reply == "off" || (candidate && (reply == "occupied" || reply == "pause" ||
                            reply == "select_location" || reply == "location_changed" || reply == "foreign_location")))
                            touched.Remove(tracked);
                        if (localCap && reply == "on")
                        {
                            widget.ActiveSite = location;
                            // A fast ownership change can share a read buffer with "on".
                            siteOffset = reader.Start;
                        }
                        if (localCap && reply == "off") widget.ActiveSite = null;
                        validate();
                    }
                    finally { files.Complete(ticket); }
                }
                catch
                {
                    // A refused first mount cannot have dispatched a game
                    // action, and must not invalidate unrelated modifiers.
                    if (!dispatched && !Morale && Food == 0)
                    {
                        files.Disarm();
                        throw;
                    }
                    Stale = true;
                    Morale = false;
                    Food = 0;
                    files.Restore(WatchingCountry ? widget : null);
                    throw;
                }
            }
            return reply;
        }

        internal static string ActionFor(string operation, decimal value, decimal currentFood)
        {
            if ((operation == "A10" || operation == "A11") && value == 0) return "stopped";
            // Use the normal daily tick for edits, without an extra immediate delivery.
            if (operation == "A11" && currentFood > 0) return "configure";
            return operation;
        }

        async Task Send(string operation, decimal value, CancellationToken cancellation, int target = 0)
        {
            if (disposed || (Stale && operation != "release" && operation != "hello"))
                throw new InvalidOperationException("EU5에 다시 연결하세요.");
            bool stop = operation == "release" || operation == "stopped";
            bool nextMorale = !stop && (operation == "A10" ? value > 0 : Morale);
            decimal nextFood = stop ? 0 : operation == "A11" ? value : Food;
            string action = ActionFor(operation, value, Food);
            bool inert = false;
            try
            {
                string selected = null;
                if (operation == "B8")
                {
                    if (value <= 0) throw new InvalidOperationException("추가할 수량을 입력하세요.");
                    string pick = await Exchange("pick", 0, Morale, Food, cancellation);
                    if (!pick.StartsWith("pick_", StringComparison.Ordinal) || !files.Goods.Contains(pick.Substring(5)))
                    {
                        CheckReply("pick", 0, pick);
                        throw new InvalidOperationException("게임에서 재화를 다시 선택하세요.");
                    }
                    selected = pick.Substring(5);
                }
                Eu5Location location = null;
                bool localCap = Eu5LocalCap.Selected(operation, target);
                if (operation == "control_cap" && touched.Contains(localCap ? "control_cap" : Eu5LocalCap.Tracking))
                    throw new InvalidOperationException("기존 최대 지배도 보정을 먼저 끄세요.");
                if ((operation == "raise_control" && target == 2) || (localCap && value > 0))
                {
                    if (localCap && !files.LocationCapAvailable)
                        throw new InvalidOperationException("지점별 보정 파일을 확인하세요.");
                    Eu5Effects.Scale(operation, value);
                    location = await Eu5Location.Resolve(files.Log,
                        ticket => Exchange("pick_location", 0, Morale, Food, cancellation, ticket: ticket), cancellation);
                    if (localCap && widget.ActiveSite != null && (widget.ActiveSite.Id != location.Id || widget.ActiveSite.Tag != location.Tag))
                        throw new InvalidOperationException("다른 지점으로 옮기려면 최대 지배도 보정을 먼저 끄세요.");
                }
                string reply = await Exchange(action, value, nextMorale, nextFood, cancellation, selected, target, location);
                CheckReply(action, value, reply);
                Morale = nextMorale;
                Food = nextFood;
                if (operation == "release") { touched.Clear(); widget.ActiveSite = null; }
                if (!Morale && Food == 0 && (action == "hello" || action == "stopped" || action == "release"))
                {
                    // The accepted request is latched and its script removed.
                    // Replacing this inert window races the next user action.
                    files.Disarm();
                    inert = true;
                }
            }
            finally
            {
                if (!Morale && Food == 0 && !inert) files.Restore(WatchingCountry ? widget : null);
            }
        }

        internal async Task Recover(CancellationToken token)
        {
            if (disposed || !Stale) throw new InvalidOperationException("EU5 연결 상태를 확인하세요.");
            await OpenWindow(token);
        }

        // Accept the new game clock as the baseline, even when a save load
        // moved the date backwards. Never replay the initial ON delivery.
        internal async Task ResumeClock(bool morale, decimal food, CancellationToken token)
        {
            if (disposed || Stale || Food != 0 || Morale || (!morale && food == 0))
                throw new InvalidOperationException("EU5 자동 지급 상태를 확인하세요.");
            Eu5Effects.Scale("A11", food);
            try
            {
                string reply = await Exchange("configure", 0, morale, food, token, resumeClock: true);
                CheckReply("configure", 0, reply);
                Morale = morale;
                Food = food;
            }
            catch
            {
                // Cancellation can also arrive during the database reload,
                // before the request reader or the worker has been created.
                files.Restore(WatchingCountry ? widget : null);
                throw;
            }
        }

        internal Task Apply(string id, decimal value, CancellationToken cancellation, int target = 0)
        {
            if (!Eu5Effects.Supports(id)) throw new ArgumentException("알 수 없는 기능입니다.");
            if (id == "land_speed" && !MovementAvailable) throw new InvalidOperationException("지상군 이동 보정 파일을 확인하세요.");
            return Send(id, value, cancellation, target);
        }

        // The in-game watcher does the cleanup even when HEXSHIFT is in the
        // background. Poll only the new, complete acknowledgement lines.
        internal bool SiteLost()
        {
            if (widget.ActiveSite == null || disposed || Stale) return false;
            try
            {
                using (var stream = new FileStream(files.Log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    long end = stream.Length;
                    if (end == siteOffset) return false;
                    if (end < siteOffset) siteOffset = 0;
                    stream.Position = Math.Max(siteOffset, end - 65536);
                    byte[] bytes = new byte[end - stream.Position];
                    int n = stream.Read(bytes, 0, bytes.Length);
                    int count = Array.LastIndexOf(bytes, (byte)'\n', n - 1, n) + 1;
                    if (count == 0) return false;
                    siteOffset = stream.Position - n + count;
                    string result = ParseCleanup(Encoding.UTF8.GetString(bytes, 0, count), widget.Session, true);
                    if (result != "site_lost") return false;
                    touched.Remove(Eu5LocalCap.Tracking);
                    widget.ActiveSite = null;
                    if (!Morale && Food == 0) files.Restore(WatchingCountry ? widget : null);
                    return true;
                }
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        // The regular host poll only signals a local wait handle. No
        // recurring command, log scan, widget rewrite or game round trip.
        internal bool MaintainRepeats()
        {
            if ((!Morale && Food == 0) || files.RenewRepeats()) return true;
            Morale = false;
            Food = 0;
            files.Restore(WatchingCountry ? widget : null);
            return false;
        }

        internal async Task Release()
        {
            if (disposed) return;
            if (touched.Count != 0) await Send("release", 0, CancellationToken.None);
            else if (Food > 0 || Morale) await Send("stopped", 0, CancellationToken.None);
            Morale = false;
            Food = 0;
            // A GUI window created at runtime may remain in EU5 after its
            // definition disappears. Give it an empty layout before unlink.
            files.Restore();
            await Task.Delay(1350);
        }

        // Normal release already cleared touched. During an unexpected country
        // transition, the host poll can precede the next game frame. Keep the
        // cleanup file available briefly and check the receipt, never replay it.
        internal bool ConfirmRetirement()
        {
            if (!WatchingCountry) return true;
            var clock = Stopwatch.StartNew();
            try
            {
                do
                {
                    using (var log = new FileStream(files.Log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                    {
                        log.Seek(Math.Max(0, log.Length - 32768), SeekOrigin.Begin);
                        using (var reader = new StreamReader(log, Encoding.UTF8))
                        {
                            string result = ParseCleanup(reader.ReadToEnd(), widget.Session, false);
                            if (result != null) return result == "retired";
                        }
                    }
                    Thread.Sleep(50);
                } while (clock.ElapsedMilliseconds < 900);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (InvalidDataException) { }
            return false;
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            files.Dispose();
        }
    }
}
