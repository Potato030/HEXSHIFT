using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using HEXSHIFT.Engine.Eu5;

namespace HEXSHIFT.Engine
{
    sealed partial class Eu5Module
    {
        const string NoLink = "EU5를 종료한 뒤 HEXSHIFT에서 플레이를 누르고 기존 저장 게임을 불러오세요.";
        string linkHint = NoLink;
        Eu5Link link;
        Eu5LinkFiles prepared;
        CancellationTokenSource linkCancellation;
        // This never enables the legacy native adapter for a resources-only build.
        bool CurrentLinkBuild
        {
            get
            {
                return profile != null && profile.ResourcesOnly && profile.steamBuild == "27086590" &&
                    profile.sha256 == "54277fb590b96577c3e9df92f9b9edd5ba308583518464850008f003e7059b73";
            }
        }
        bool Linked { get { return CurrentLinkBuild && link != null && !link.Stale; } }

        static string LinkHint(Feature feature)
        {
            Eu5Bonus bonus;
            if (Eu5Bonus.ById.TryGetValue(feature.id, out bonus)) return bonus.Hint;
            Eu5OneShot action;
            if (Eu5OneShot.ById.TryGetValue(feature.id, out action)) return action.Hint;
            switch (feature.id)
            {
                case "A10": return "지상군 사기 최대치 유지";
                case "A11": return "영지·지상군 식량 매일 보급";
                case "A12": return "식량 생산량 증가";
                case "A13": return "인구 성장률 증가";
                case "A16": return "월간 금화 수입 추가";
                case "A20": return "해상군이 주는 피해 조정";
                case "court_999": return "궁정에 99/99/99 인물 1명 추가";
                case "B6": return "지상군·해상군 지휘관 공석 충원";
                case "B8": return "자국 전용 수도 시장에 선택한 재화 추가";
                default: return feature.label + (feature.min < 0 ? " 조정" : " 증가");
            }
        }

        public override string[] PrepareLaunch()
        {
            // Only the new Play process is given this argument. Do not edit
            // Steam preferences, active playsets or user profile locations.
            return new[] { "--debug_mode" };
        }

        static string ConnectionHint(Exception error)
        {
            if (error is TimeoutException) return NoLink;
            if (error is UnauthorizedAccessException)
                return "EU5 설치 폴더와 문서 폴더의 쓰기 권한을 확인하세요.";
            if (error is InvalidDataException || error is InvalidOperationException)
                return error.Message;
            if (error is IOException)
                return "EU5 설치 폴더와 문서 폴더의 연동 파일 및 로그를 확인하세요.";
            return "EU5 추가 기능에 연결하지 못했습니다. 게임 상태를 확인한 뒤 다시 연결하세요.";
        }

        void PrepareWidget(int pid, string path)
        {
            if (prepared != null && prepared.Pid == pid) return;
            CancelPreparation();
            try { prepared = Eu5LinkFiles.Prepare(pid, path); }
            catch (Exception e)
            {
                Log("EU5 widget: " + e);
                linkHint = ConnectionHint(e);
            }
        }

        public override void CancelPreparation()
        {
            if (prepared == null) return;
            try { prepared.Dispose(); }
            catch (Exception e) { Log("EU5 pending files: " + e); }
            finally { prepared = null; }
        }

        async Task ConnectInternal(CancellationToken token)
        {
            if (prepared == null) return;
            try
            {
                link = await Eu5Link.Connect(prepared, country, () => { CheckedCountry(); }, token);
                prepared = null;
                linkCancellation = new CancellationTokenSource();
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception e)
            {
                Log("EU5 link: " + e);
                linkHint = ConnectionHint(e);
            }
            finally { CancelPreparation(); }
            token.ThrowIfCancellationRequested();
            CheckedCountry();
        }

        async Task ApplyInternal(Feature f, bool? enabled)
        {
            bool persistent = f.kind == "modifier" || f.kind == "toggle";
            bool on = !persistent || (enabled ?? !Enabled(f));
            decimal value = !on ? 0 : f.id == "A10" ? 1 : f.value;
            busy = true;
            EmitState();
            try
            {
                await link.Apply(f.id, value, linkCancellation.Token, f.targetIndex);
                if (Eu5Effects.IsStat(f.id))
                {
                    if (value == 0) modifiers.Remove(f.id);
                    else modifiers[f.id] = value;
                }
                string message = !persistent ? "적용 완료" : value == 0 ? "꺼짐" :
                    f.id == "A10" ? "켜짐" : "적용값 " + value;
                Notice(f.label, message, false);
            }
            finally
            {
                if (link != null && link.Stale) linkHint = "추가 기능을 사용하려면 다시 연결하세요.";
                busy = false;
            }
        }

        async Task RefreshInternal()
        {
            busy = true;
            try { await link.Pulse(linkCancellation.Token); }
            catch (OperationCanceledException) { }
            catch (Exception e)
            {
                linkHint = "추가 기능을 사용하려면 다시 연결하세요.";
                Log("EU5 pulse: " + e);
                Notice("EU5 응답 없음", linkHint, true);
            }
            finally { busy = false; }
        }

        public override async Task BeforeDisconnect()
        {
            if (link == null) return;
            try { await link.Release(); }
            catch (Exception e)
            {
                Log("EU5 release: " + e);
                Notice("EU5 보정 해제 확인 실패", "게임에서 보정 상태를 확인하세요.", true);
            }
        }

        void CloseInternal()
        {
            if (linkCancellation != null)
            {
                linkCancellation.Cancel();
                linkCancellation.Dispose();
                linkCancellation = null;
            }
            if (link != null)
            {
                try
                {
                    bool retired;
                    try { retired = link.ConfirmRetirement(); }
                    finally { link.Dispose(); }
                    if (!retired)
                        Notice("EU5 보정 확인 필요", "이전 국가의 보정 해제 여부를 확인하지 못했습니다.", true);
                }
                catch (Exception e)
                {
                    Log("EU5 restore: " + e);
                    Notice("EU5 임시 파일 정리 실패", "변경된 파일은 그대로 두었습니다.", true);
                }
                link = null;
            }
            linkHint = NoLink;
        }
    }
}
