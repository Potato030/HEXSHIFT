using System;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using HEXSHIFT.Engine.Eu5;
using HEXSHIFT.Trainer;

namespace HEXSHIFT.Engine
{
    sealed partial class Eu5Module
    {
        int linkPid;
        string linkPath;
        Dictionary<string, decimal> pendingResume;

        internal override bool CanRetryLink
        {
            get { return Connected && CurrentLinkBuild && linkPid > 0 && addresses.Count > 0 && !Linked; }
        }

        internal override async Task RetryLink(CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            if (!CanRetryLink) throw new InvalidOperationException("현재 연결 상태를 확인하세요.");
            CheckedCountry();
            if (link == null)
            {
                PrepareWidget(linkPid, linkPath);
                await ConnectInternal(token);
            }
            else
            {
                // Keep the existing ownership ledger and cleanup command even
                // if an acknowledgement was lost. Never replay the action.
                try { await link.Recover(token); }
                catch (OperationCanceledException) { throw; }
                catch (Exception e)
                {
                    Log("EU5 link retry: " + e);
                    linkHint = ConnectionHint(e);
                }
            }
            token.ThrowIfCancellationRequested();
            CheckedCountry();
            if (!Linked) throw new InvalidOperationException(linkHint);
            if (pendingResume != null) await RestoreResume(pendingResume, token);
            token.ThrowIfCancellationRequested();
            CheckedCountry();
            if (!Linked) throw new InvalidOperationException(linkHint);
            ReportConnection();
        }

        // A loading game invalidates all earlier addresses, including the
        // country and culture. The host also checks the original process.
        static string ProbeCountry(Profile known, int pid, string path)
        {
            using (var view = new MemorySession(pid, path, true))
            {
                long root = view.LocalCountry(known.playerManagerRva, known.countryDatabaseRva,
                    known.playerVtableRva, known.countryVtableRva);
                string tag = Encoding.ASCII.GetString(view.Read(root + known.countryTagOffset, 4)).TrimEnd('\0');
                known.CheckTag(tag);
                return view.IsCountry(root, known.countryVtableRva, known.countryTagOffset, tag) ? tag : null;
            }
        }

        internal override SessionResume CaptureResume()
        {
            if (!CurrentLinkBuild || addresses.Count == 0) return null;
            Profile known = profile;
            var values = new Dictionary<string, decimal>(StringComparer.Ordinal);
            if (Linked)
            {
                foreach (var entry in modifiers)
                    if (Eu5Effects.IsStat(entry.Key) && entry.Key != "control_cap")
                        values[entry.Key] = entry.Value;
                if (link.Morale) values["A10"] = 1;
                if (link.Food > 0) values["A11"] = link.Food;
            }
            return new SessionResume((pid, path) => ProbeCountry(known, pid, path), values);
        }

        internal override async Task RestoreResume(IDictionary<string, decimal> values, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            CheckedCountry();
            // Consume the list before submitting any action. A timeout may
            // mean the game has already accepted that action.
            pendingResume = null;
            if (!Linked)
            {
                if (values.Count != 0) pendingResume = new Dictionary<string, decimal>(values);
                if (Resuming) ReportConnection();
                return;
            }

            int restored = 0;
            decimal food, morale;
            values.TryGetValue("A10", out morale);
            values.TryGetValue("A11", out food);
            if (morale == 1 || food > 0)
            {
                try
                {
                    await link.ResumeClock(morale == 1, food, token);
                    if (link.Morale) ++restored;
                    if (link.Food > 0) ++restored;
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception error) { Log("EU5 resume clock: " + error.Message); }
            }

            foreach (var pair in values)
            {
                if (!Linked) break;
                Feature feature;
                if (!Eu5Effects.IsStat(pair.Key) || pair.Key == "control_cap" || pair.Value == 0 ||
                    !features.TryGetValue(pair.Key, out feature) || feature.targets != null ||
                    !Ready(feature) || pair.Value < feature.min || pair.Value > feature.max) continue;
                token.ThrowIfCancellationRequested();
                CheckedCountry();
                try
                {
                    await link.Apply(pair.Key, pair.Value, token);
                    modifiers[pair.Key] = pair.Value;
                    ++restored;
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception error)
                {
                    Log("EU5 resume " + pair.Key + ": " + error.Message);
                    // Stat edits require pause. Avoid a series of rejected
                    // requests while the game clock is running.
                    if (error is Eu5Link.NeedsPause) break;
                }
            }
            if (!Linked)
            {
                linkHint = "지속 기능 복원 중 추가 연결이 끊겼습니다. 적용 상태를 확인하세요.";
                if (Resuming) ReportConnection();
                return;
            }
            if (restored < values.Count)
                Notice("EU5 지속 기능 " + restored + "/" + values.Count + "개 복원", "꺼진 기능을 확인하세요.", true);
            else if (Resuming) ReportConnection();
        }
    }
}
