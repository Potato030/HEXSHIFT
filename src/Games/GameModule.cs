using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;

namespace HEXSHIFT.Engine
{
    // Only used by the automatic connection path. Manual actions still report
    // the original error and never repeat a request.
    sealed class GameLoadingException : InvalidOperationException
    {
        internal GameLoadingException(string message) : base(message) { }
    }

    // A failed session is always disposed. The probe must use a fresh,
    // read-only view, retaining neither its process handle nor any address.
    internal sealed class SessionResume
    {
        internal readonly Func<int, string, string> Probe;
        internal readonly Dictionary<string, decimal> Values;

        internal SessionResume(Func<int, string, string> probe, IDictionary<string, decimal> values)
        {
            if (probe == null) throw new ArgumentNullException("probe");
            Probe = probe;
            Values = new Dictionary<string, decimal>(values, StringComparer.Ordinal);
        }
    }

    // Public data shared with the desktop. The build assigns ownership from the module's directory.
    public sealed class Feature
    {
        public string id, label, group, game, mode, status, kind, unitLabel, warning, hint;
        public decimal step, min, max, value;
        public int unitScale, defaultKey, defaultMod, decreaseKey, decreaseMod;
        public bool canStopBusy;
        public string[] targets;
        // Selection is session-local. Never persist a selected person or location.
        internal int targetIndex { get; set; }
    }

    public sealed class GameSpec
    {
        public string kind, installDir, executable, profile, legacyKey, saveExtension;
        public bool confirmSolo, integers, repeat, diagnostics, assistedLaunch;
    }

    // Compiled into this application. Modules receive their own definitions and no UI or settings object.
    abstract class GameModule : IDisposable
    {
        public abstract string Id { get; }
        public GameSpec Spec { get; private set; }

        // Missing features may belong to another build. Only retire explicit IDs.
        internal virtual IEnumerable<string> RetiredFeatureIds { get { yield break; } }

        protected string root, data, country = "";
        protected bool busy;
        protected IDictionary<string, Feature> features;
        protected Action<string, string, bool> Notice;
        protected Action<string> Log;
        protected Action EmitState;
        public string Country
        {
            get
            {
                return country;
            }
        }

        public bool Busy
        {
            get
            {
                return busy;
            }
        }

        internal void Initialize(GameSpec spec, IDictionary<string, Feature> rows, string rootPath, string dataPath, Action<string, string, bool> notice, Action<string> log, Action stateChanged)
        {
            Spec = spec;
            features = rows;
            root = rootPath;
            data = dataPath;
            Notice = notice;
            Log = log;
            EmitState = stateChanged;
            Load();
        }

        protected virtual void Load()
        {
        }

        public abstract bool Connected { get; }

        public virtual object ProfileSummary
        {
            get
            {
                return null;
            }
        }

        public virtual string Status
        {
            get
            {
                return Connected ? "직접 연결 · " + Country : "게임 실행 중";
            }
        }

        // Only a compiled module can opt into arguments for a new assisted launch.
        // The renderer cannot supply an executable or arguments to this hook.
        public virtual string[] PrepareLaunch()
        {
            throw new InvalidOperationException("이 게임에는 별도 실행 설정이 없습니다.");
        }

        // Called only after a file has been selected in the native dialog.
        public virtual string PrepareSaveFolder()
        {
            throw new InvalidOperationException("세이브 가져오기를 지원하지 않습니다.");
        }

        public abstract Task Connect(Process process, string path, CancellationToken cancellation);

        // Only compiled modules can opt into recovery. No desktop request
        // supplies the expected country, a probe or values to reapply.
        internal string ResumeCountry { get; set; }
        internal bool Resuming { get { return !String.IsNullOrEmpty(ResumeCountry); } }
        internal virtual SessionResume CaptureResume() { return null; }
        internal virtual Task RestoreResume(IDictionary<string, decimal> values, CancellationToken token)
        {
            return Task.FromResult(false);
        }

        internal virtual bool CanRetryLink { get { return false; } }
        internal virtual Task RetryLink(CancellationToken token)
        {
            throw new InvalidOperationException("현재 연결은 추가 기능 재시도를 지원하지 않습니다.");
        }

        public abstract bool Ready(Feature feature);
        public abstract Task Apply(Feature feature, bool? enabled);
        // Modules that re-read balances asynchronously can preserve direction
        // even when the old value was already at a bound.
        public virtual Task ApplyStep(Feature feature, bool decrease)
        {
            return Apply(feature, null);
        }

        public virtual bool CanStopBusy(Feature feature)
        {
            return feature.canStopBusy;
        }

        public virtual bool TryStop(Feature feature)
        {
            return false;
        }

        public virtual bool Enabled(Feature feature)
        {
            return false;
        }

        public virtual decimal? Current(Feature feature)
        {
            return null;
        }

        public virtual decimal AppliedValue(Feature feature)
        {
            return Current(feature) ?? feature.value;
        }

        public virtual string Hint(Feature feature)
        {
            return feature.hint ?? feature.label;
        }

        public virtual string Warning(Feature feature)
        {
            return feature.warning;
        }

        // A temporary block describes the disabled action, not the feature.
        public virtual string UnavailableReason(Feature feature)
        {
            return null;
        }

        public virtual string Hold(string id)
        {
            return null;
        }

        public virtual bool WaitingForGame(string reason)
        {
            return false;
        }

        internal bool CanWaitForGame(InvalidOperationException error)
        {
            return error is GameLoadingException || WaitingForGame(error.Message);
        }

        public virtual void Check()
        {
        }

        public virtual Task Poll()
        {
            return Task.FromResult(false);
        }

        public virtual Task<string> Diagnostics()
        {
            throw new InvalidOperationException("현재 연결은 진단을 지원하지 않습니다.");
        }

        public virtual void Cancel()
        {
        }

        public virtual void CancelPreparation() { }

        public virtual Task BeforeDisconnect()
        {
            return Task.FromResult(false);
        }

        public abstract void Disconnect();
        public virtual void Dispose()
        {
            Disconnect();
        }
    }

    // A preview has controls for display only and no trainer implementation.
    sealed class PreviewGame : GameModule
    {
        readonly string key;
        public PreviewGame(string id)
        {
            key = id;
        }

        public override string Id
        {
            get
            {
                return key;
            }
        }

        public override bool Connected
        {
            get
            {
                return false;
            }
        }

        public override string Status
        {
            get
            {
                return "게임 실행됨 · 치트 미구현";
            }
        }

        public override bool Ready(Feature f)
        {
            return false;
        }

        public override Task Connect(Process process, string path, CancellationToken cancellation)
        {
            throw new InvalidOperationException("연결 기능은 준비 중입니다.");
        }

        public override Task Apply(Feature feature, bool? enabled)
        {
            throw new InvalidOperationException("치트 미구현");
        }

        public override void Disconnect()
        {
        }
    }
}
