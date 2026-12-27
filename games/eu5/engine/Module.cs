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
        string supplyPreview = "재화 상세 패널을 열면 공급 대상이 표시됩니다.";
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

        public override string Hint(Feature f)
        {
            if (Hold(f.id) != null)
                return Hold(f.id);
            if (Linked && Eu5Effects.Supports(f.id))
                return LinkHint(f.id);
            if (f.mode == "internal")
                return "기존 게임 내부 치트에서 사용하는 기능입니다.";
            if (f.id == "B8")
                return supplyPreview + " · 수도 공유 시장을 이용하는 다른 국가에도 영향을 줍니다. 일시정지 후 적용하세요.";
            if (f.id == "A11")
                return "매 게임 날짜 변경 시 영지·육군 식량 반복 보급. 반복 실행과 꺼짐 후 중단 확인. 부족한 식량의 실제 충전량은 미검증. 꺼짐·연결 해제·앱 종료 시 대기 요청 취소.";
            if (f.kind == "modifier")
                return "수치 조절 후 적용/켜짐, 꺼짐은 전용 보정 제거. 일시정지 후 조작. 적용·해제·날짜 진행 확인. 식량 생산 % +70 게임 표시 사용자 확인. 저장 후 게임 재시작 시 정의가 유실됩니다. 별도 테스트 저장에서 사용하세요.";
            if (f.id == "A10")
                return "플레이어 육군의 자연 회복 처리 시 최대 사기 충전. 일시정지 또는 회복을 건너뛰는 상황에서는 대기합니다.";
            if (Advanced(f.id))
                return "일시정지 후 적용하세요. 게임 자체 생성·배치 절차를 호출합니다. 재검증 대기.";
            return "추가/감소할 양을 조절하고 적용하세요." + (f.id.StartsWith("culture_") ? " 같은 문화를 사용하는 국가에도 반영됩니다." : "");
        }

        public override async Task Connect(Process selected, string path, CancellationToken token)
        {
            session = new MemorySession(selected.Id, path);
            var current = session;
            var matched = await Task.Run(() => profiles.Select(current.ImageHash()));
            token.ThrowIfCancellationRequested();
            profile = matched;
            if (CurrentLinkBuild) PrepareWidget(selected.Id, path);
            countryRoot = await Task.Run(() => current.LocalCountry(matched.playerManagerRva, matched.countryDatabaseRva, matched.playerVtableRva, matched.countryVtableRva));
            token.ThrowIfCancellationRequested();
            country = Encoding.ASCII.GetString(current.Read(countryRoot + profile.countryTagOffset, 4)).TrimEnd('\0');
            profile.CheckTag(country);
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
            if (CurrentLinkBuild && !Linked)
                Notice("EU5 · 기본 " + addresses.Count + "개 연결", linkHint, false);
            else
                Notice("EU5 연결 · " + country, "직접 연결 " + addresses.Count + "개" +
                    (Linked ? " · 추가 기능 " + Eu5Effects.Ids.Count(id => Hold(id) == null) + "개" : ""), false);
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
            Notice(f.label, "꺼짐 · 대기 요청 취소 / 이후 반복 보급 중지", false);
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
                    Notice(f.label, on ? "켜짐 · 다음 회복 처리부터 적용" : "꺼짐", false);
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
                Notice(f.label + " · " + country, "적용 확인 · " + (address.last * f.unitScale).ToString("0.#####"), false);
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
                    Notice(f.label, "수도 시장 #" + supplied.MarketId + " · " + supplied.Key + " +" + value + " · 공유 시장 전체에 반영", false);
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
                    Notice(f.label, want ? "켜짐 · 적용값 " + applied : "꺼짐 · 전용 보정 제거 확인", false);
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
                        Notice(f.label, "켜짐 · 매 게임 날짜 변경 시 " + value + "% 보급", false);
                }
                else
                    Notice(f.label, "게임 요청 처리 완료 · 게임에서 결과를 확인하세요", false);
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
                Notice("최대 지배도 보정", "지점의 소유권 또는 통제권이 바뀌어 보정을 해제했습니다.", false);
            }
            if (Linked && link.NeedsRefresh)
                await RefreshInternal();
            if (session == null || profile == null || profile.ResourcesOnly || addresses.Count == 0)
                return;
            try
            {
                var target = GoodsSupply.Resolve(session, countryRoot);
                supplyPreview = "현재 대상: " + target.Key + " · 수도 시장 #" + target.MarketId + " (공유 시장)";
            }
            catch (Exception e)
            {
                supplyPreview = e.Message;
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
            supplyPreview = "재화 상세 패널을 열면 공급 대상이 표시됩니다.";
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
