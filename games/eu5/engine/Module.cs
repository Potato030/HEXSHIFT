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
using HEXSHIFT.Trainer;
using HEXSHIFT.Engine.Eu5;

namespace HEXSHIFT.Engine
{
    sealed partial class Eu5Module : GameModule
    {
        sealed class Address
        {
            public long location;
            public decimal last;
        }

        Eu5Profiles profiles;
        Profile profile;
        MemorySession session;
        long countryRoot, cultureRoot;
        int cultureId;
        CancellationTokenSource foodCancellation = new CancellationTokenSource();
        readonly NativeActionClient native = new NativeActionClient();
        MoraleHook morale;
        readonly Dictionary<string, Address> addresses = new Dictionary<string, Address>();
        Dictionary<string, decimal> modifiers = new Dictionary<string, decimal>();
        bool foodEnabled;
        decimal foodAmount;
        int foodDay = int.MinValue, foodGeneration;
        string supplyPreview = "";
        public override string Id
        {
            get
            {
                return "eu5";
            }
        }

        protected override void Load()
        {
            profiles = Eu5Profiles.Load(Path.Combine(root, "resources", Spec.profile));
        }

        public override bool Connected
        {
            get
            {
                return session != null;
            }
        }

        public override object ProfileSummary
        {
            get
            {
                if (profile == null) return null;
                return Linked ? (object)new { profile.steamBuild, resourceIds = profile.fields.Select(f => f.id).ToArray(),
                    sessionLink = true } : profile.Summary();
            }
        }

        public override void Check()
        {
            CheckedCountry();
            if (morale != null && morale.Enabled)
                morale.Pulse();
        }

        static bool Advanced(string id)
        {
            int n;
            return id == "B6" || id == "B8" || id == "court_999" || (id.StartsWith("A") && int.TryParse(id.Substring(1), out n) && n >= 11 && n <= 20);
        }

        // Runtime safety checks remain enabled for every build.
        public override string Hold(string id)
        {
            if (Eu5Effects.Extended(id) && profile != null && !CurrentLinkBuild)
                return "이 버전에서는 지원하지 않습니다.";
            if (Linked && id == "land_speed" && !link.MovementAvailable)
                return "지상군 이동 보정 파일을 확인하세요.";
            if (Linked && Eu5Effects.Supports(id)) return null;
            if (CurrentLinkBuild && Eu5Effects.Supports(id))
                return linkHint;
            return profile == null ? null : profile.Hold(id);
        }

        public override bool Ready(Feature f)
        {
            return profile != null && Hold(f.id) == null && f.mode == "external" && Connected && addresses.Count > 0 &&
                (addresses.ContainsKey(f.id) || f.id == "A10" || Advanced(f.id) || (Linked && Eu5Effects.Extended(f.id)));
        }

        public override bool Enabled(Feature f)
        {
            if (CurrentLinkBuild && Eu5Effects.Supports(f.id))
                return Linked && (f.id == "A10" ? link.Morale : f.id == "A11" ? link.Food > 0 : modifiers.ContainsKey(f.id));
            return f.id == "A10" ? morale != null && morale.Enabled : f.id == "A11" ? foodEnabled : modifiers.ContainsKey(f.id);
        }

        public override decimal? Current(Feature f)
        {
            Address address;
            decimal applied;
            if (addresses.TryGetValue(f.id, out address))
                return address.last * f.unitScale;
            return modifiers.TryGetValue(f.id, out applied) ? (decimal? )applied : null;
        }

        public override decimal AppliedValue(Feature f)
        {
            if (Linked && f.id == "A11") return link.Food;
            if (Linked && f.id == "A10") return link.Morale ? 1 : 0;
            return f.id == "A11" ? foodAmount : base.AppliedValue(f);
        }

        bool SharedMarket(Feature f)
        {
            return f.id == "B8" && profile != null && !profile.ResourcesOnly && !Linked;
        }

        public override string Warning(Feature f)
        {
            return SharedMarket(f) ? "같은 시장의 AI 국가에도 영향" : base.Warning(f);
        }

        public override string Hint(Feature f)
        {
            if (SharedMarket(f))
                return "수도 공유 시장에 재화 추가" + supplyPreview;
            if (Eu5Effects.Supports(f.id)) return LinkHint(f);
            if (f.kind == "action") return f.label;
            return f.label + " 추가";
        }

        public override async Task Connect(Process selected, string path, CancellationToken token)
        {
            session = new MemorySession(selected.Id, path);
            var current = session;
            var matched = await Task.Run(() => profiles.Select(current.ImageHash()));
            token.ThrowIfCancellationRequested();
            profile = matched;
            if (CurrentLinkBuild)
            {
                linkPid = selected.Id;
                linkPath = path;
                PrepareWidget(linkPid, linkPath);
            }
            countryRoot = await Task.Run(() => current.LocalCountry(matched.playerManagerRva, matched.countryDatabaseRva, matched.playerVtableRva, matched.countryVtableRva));
            token.ThrowIfCancellationRequested();
            country = Encoding.ASCII.GetString(current.Read(countryRoot + profile.countryTagOffset, 4)).TrimEnd('\0');
            profile.CheckTag(country);
            if (Resuming && ResumeCountry != country)
                throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");
            cultureId = BitConverter.ToInt32(current.Read(countryRoot + profile.countryCultureOffset, 4), 0);
            cultureRoot = current.DatabaseObject(profile.cultureDatabaseRva, cultureId, profile.cultureVtableRva, 8);
            CheckedCountry();
            foreach (var field in profile.fields)
            {
                long address = (field.target == "culture" ? cultureRoot : countryRoot) + field.offset;
                addresses[field.id] = new Address
                {
                    location = address,
                    last = (decimal)current.ReadInt64(address) / profile.scale
                };
                features[field.id].unitScale = field.unitScale;
            }

            if (CurrentLinkBuild)
                await ConnectInternal(token);
            if (!Resuming) ReportConnection();
        }

        void ReportConnection()
        {
            if (CurrentLinkBuild && !Linked)
                Notice("EU5 · 기본 " + addresses.Count + "개 연결", linkHint, false);
            else
                Notice("EU5 연결 · " + country, "기본 " + addresses.Count + "개" +
                    (Linked ? " · 추가 " + Eu5Effects.Ids.Count(id => Hold(id) == null) + "개" : ""), false);
        }

        long CheckedCountry()
        {
            if (session == null)
                throw new InvalidOperationException("게임에 먼저 연결하세요.");
            long local = session.LocalCountry(profile.playerManagerRva, profile.countryDatabaseRva, profile.playerVtableRva, profile.countryVtableRva);
            if (local != countryRoot || !session.IsCountry(local, profile.countryVtableRva, profile.countryTagOffset, country))
                throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");
            return local;
        }

        public override bool CanStopBusy(Feature f)
        {
            return !CurrentLinkBuild && base.CanStopBusy(f);
        }

        public override bool TryStop(Feature f)
        {
            if (CurrentLinkBuild || f.id != "A11" || Hold(f.id) != null)
                return false;
            foodGeneration++;
            foodEnabled = false;
            foodCancellation.Cancel();
            native.CancelPending(5);
            Notice(f.label, "꺼짐", false);
            return true;
        }

        public override async Task Apply(Feature f, bool? enabled)
        {
            if (!Ready(f))
                throw new InvalidOperationException("EU5에 먼저 연결하세요.");
            if (Linked && Eu5Effects.Supports(f.id))
            {
                await ApplyInternal(f, enabled);
                return;
            }
            if (Eu5Effects.Extended(f.id)) throw new InvalidOperationException(NoLink);
            if (f.id == "A10")
            {
                bool on = enabled ?? !Enabled(f);
                busy = true;
                try
                {
                    CheckedCountry();
                    if (on && morale == null)
                        morale = new MoraleHook(session, BitConverter.ToInt32(session.Read(countryRoot + 16, 4), 0));
                    if (morale != null)
                        morale.SetEnabled(on);
                    Notice(f.label, on ? "다음 회복부터 적용" : "꺼짐", false);
                }
                finally
                {
                    busy = false;
                }

                return;
            }

            if (Advanced(f.id))
            {
                await ExecuteAdvanced(f, enabled ?? (f.kind == "modifier" ? !Enabled(f) : true), false);
                return;
            }

            busy = true;
            try
            {
                CheckedCountry();
                Address address = addresses[f.id];
                Field field = profile.fields.First(x => x.id == f.id);
                if (field.target == "culture" && (BitConverter.ToInt32(session.Read(countryRoot + profile.countryCultureOffset, 4), 0) != cultureId || session.ReadInt64(cultureRoot) != session.ModuleBase + profile.cultureVtableRva || BitConverter.ToInt32(session.Read(cultureRoot + 8, 4), 0) != cultureId))
                    throw new InvalidOperationException("주류 문화가 바뀌었습니다. 다시 연결하세요.");
                long raw = f.kind == "action" ? session.SetFixed(address.location, profile.scale, 0, field.min, field.max) : session.AddFixed(address.location, profile.scale, f.value / f.unitScale, field.min, field.max);
                address.last = (decimal)raw / profile.scale;
                Notice(f.label + " · " + country, "적용 후 " + (address.last * f.unitScale).ToString("0.#####"), false);
            }
            catch (ValueChangedBeforeApplyException)
            {
                // No change was attempted. The next manual attempt must pass
                // the same session, country, culture and value checks again.
                throw;
            }
            catch
            {
                addresses.Remove(f.id);
                throw;
            }
            finally
            {
                busy = false;
            }
        }

        async Task ExecuteAdvanced(Feature f, bool enabled, bool repeating)
        {
            if (profile == null || profile.ResourcesOnly)
                throw new InvalidOperationException("현재 빌드에서는 이 기능을 실행할 수 없습니다.");
            if (f.id == "A11" && (!enabled || (!repeating && f.value == 0)))
            {
                foodGeneration++;
                foodEnabled = false;
                foodCancellation.Cancel();
                native.CancelPending(5);
                return;
            }

            if (f.id == "A11" && !repeating && foodEnabled)
            {
                CheckedCountry();
                foodAmount = f.value;
                Notice(f.label, "다음 보급부터 " + foodAmount + "%", false);
                return;
            }
            if (f.id == "A11" && !repeating)
            {
                foodCancellation.Dispose();
                foodCancellation = new CancellationTokenSource();
            }

            CancellationToken cancellation = f.id == "A11" ? foodCancellation.Token : CancellationToken.None;
            busy = true;
            EmitState();
            var current = session;
            int generation = foodGeneration;
            decimal value = repeating ? foodAmount : f.value;
            try
            {
                long local = CheckedCountry();
                int id = BitConverter.ToInt32(current.Read(local + 16, 4), 0);
                if (f.id == "B8")
                {
                    var supplied = await Task.Run(() => GoodsSupply.Apply(current, local, value, () => current.LocalCountry(profile.playerManagerRva, profile.countryDatabaseRva, profile.playerVtableRva, profile.countryVtableRva)));
                    Notice(f.label, "공유 시장 #" + supplied.MarketId + " · " + supplied.Key + " +" + value, false);
                    return;
                }

                int number = 0, operation = f.id == "court_999" ? 1 : f.id == "B6" ? 2 : f.id == "A11" ? 5 : enabled ? 3 : 4;
                if (operation == 3 || operation == 4)
                    number = int.Parse(f.id.Substring(1));
                long raw = checked((long)(value * (number == 16 ? 100000m : 1000m)));
                string reply = await Task.Run(() => native.Execute(current, Path.Combine(root, "runtime", "HEXSHIFT.Native.dll"), operation, id, number, raw, cancellation));
                LocalLog.Append(data, "native-actions.log", f.id + " " + enabled + " " + value + " " + reply);

                CheckedCountry();
                if (operation == 3 || operation == 4)
                {
                    modifiers = NativeModifiers.Read(current, local);
                    decimal applied;
                    bool present = modifiers.TryGetValue(f.id, out applied), want = enabled && value != 0;
                    if (want ? (!present || applied != value) : present)
                        throw new InvalidOperationException("요청은 처리됐지만 보정 적용 값을 확인하지 못했습니다. 반복 클릭하지 말고 게임 상태를 확인하세요.");
                    Notice(f.label, want ? "적용값 " + applied : "꺼짐", false);
                }
                else if (f.id == "A11")
                {
                    if (generation != foodGeneration)
                        return;
                    foodEnabled = true;
                    foodAmount = value;
                    long state = current.ReadInt64(current.ModuleBase + 0xfacd1e8);
                    foodDay = BitConverter.ToInt32(current.Read(state + 8, 4), 0) / 24;
                    if (!repeating)
                        Notice(f.label, "매일 " + value + "% 보급", false);
                }
                else
                    Notice(f.label, "요청 처리 완료", false);
            }
            catch
            {
                if (f.id == "A11")
                    foodEnabled = false;
                throw;
            }
            finally
            {
                busy = false;
            }
        }

        public override async Task Poll()
        {
            if (Linked && link.SiteLost())
            {
                modifiers.Remove("control_cap");
                Notice("최대 지배도 보정 해제", "소유권 또는 통제권 변경", false);
            }
            if (Linked && !link.MaintainRepeats())
                Notice("사기·식량 자동 지급 중지", "다시 사용할 기능을 켜세요.", true);
            if (session == null || profile == null || profile.ResourcesOnly || addresses.Count == 0)
                return;
            try
            {
                var target = GoodsSupply.Resolve(session, countryRoot);
                supplyPreview = " (" + target.Key + " · 시장 #" + target.MarketId + ")";
            }
            catch (Exception)
            {
                supplyPreview = "";
            }

            try
            {
                modifiers = NativeModifiers.Read(session, countryRoot);
                if (foodEnabled)
                {
                    long state = session.ReadInt64(session.ModuleBase + 0xfacd1e8);
                    int day = BitConverter.ToInt32(session.Read(state + 8, 4), 0) / 24;
                    if (day != foodDay)
                    {
                        foodDay = day;
                        await ExecuteAdvanced(features["A11"], true, true);
                    }
                }
            }
            catch (OperationCanceledException)
            {
            }
            catch (Exception e)
            {
                foodEnabled = false;
                foodCancellation.Cancel();
                native.CancelPending(5);
                Notice("고급 기능 상태 확인 실패", e.Message, true);
            }
        }

        public override async Task<string> Diagnostics()
        {
            if (profile != null && profile.ResourcesOnly)
                throw new InvalidOperationException("현재 EU5 빌드는 고급 진단을 지원하지 않습니다.");
            if (session == null)
                throw new InvalidOperationException("EU5에 먼저 연결하세요.");
            busy = true;
            try
            {
                long local = CheckedCountry();
                var current = session;
                var report = await Task.Run(() => new ExternalDiagnostics(current).Read(local, profile.countryVtableRva));
                CheckedCountry();
                string reportPath = Path.Combine(data, "external-diagnostics.json");
                File.WriteAllText(reportPath, new JavaScriptSerializer().Serialize(report));
                return reportPath;
            }
            finally
            {
                busy = false;
            }
        }

        void StopAdvanced()
        {
            foodGeneration++;
            foodEnabled = false;
            foodCancellation.Cancel();
            native.CancelPending();
            foodDay = int.MinValue;
            modifiers.Clear();
            supplyPreview = "";
        }

        public override void Cancel()
        {
            if (linkCancellation != null) linkCancellation.Cancel();
            StopAdvanced();
            if (morale != null && morale.Enabled)
            {
                try
                {
                    morale.SetEnabled(false);
                }
                catch (Exception e)
                {
                    Log("Morale stop: " + e);
                    Notice("사기 충전 중지 확인 실패", e.Message, true);
                }
            }
        }

        public override void Disconnect()
        {
            // Target choices are session preferences. Detach also runs while
            // waiting for the player to finish loading a country.
            CloseInternal();
            linkPid = 0;
            linkPath = null;
            pendingResume = null;
            StopAdvanced();
            if (morale != null)
            {
                try
                {
                    morale.Dispose();
                }
                catch (Exception e)
                {
                    Log("Morale detach: " + e);
                    Notice("사기 후크 복구 확인 실패", e.Message + " · 게임과 앱을 다시 실행하세요.", true);
                }

                morale = null;
            }

            if (session != null)
            {
                session.Dispose();
                session = null;
            }

            profile = null;
            addresses.Clear();
            countryRoot = cultureRoot = 0;
            cultureId = 0;
            country = "";
        }

        public override void Dispose()
        {
            CancelPreparation();
            Disconnect();
            foodCancellation.Dispose();
        }

        public override bool WaitingForGame(string reason)
        {
            switch (reason)
            {
                case "플레이할 국가를 불러오세요.":
                case "플레이 국가가 아직 정해지지 않았습니다.":
                case "게임 데이터베이스가 준비되지 않았습니다.":
                case MemorySession.PlayerCountError:
                case "현재 로컬 플레이어를 확실하게 식별하지 못했습니다.":
                case "게임 값을 읽을 수 없습니다. 연결을 다시 확인하세요.":
                    return true;
                default:
                    return false;
            }
        }
    }
}
