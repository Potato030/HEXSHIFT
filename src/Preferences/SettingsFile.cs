using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine
{
    // Only a confirmed missing file is a first run. Never turn a sharing
    // violation into an empty profile that startup or shutdown can persist.
    sealed class SettingsFile
    {
        internal const string LockedMessage = "설정 파일을 열 수 없어 저장을 중지했습니다. 파일 잠금을 해제하고 다시 시도하세요.";
        readonly string path;
        readonly Action<string> log;
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        byte[] original;
        bool repair;
        bool backupCurrent;
        internal bool Blocked { get; private set; }
        internal string Warning { get; private set; }

        internal SettingsFile(string directory, Action<string> log)
        {
            path = Path.Combine(directory, "settings.json");
            this.log = log;
        }

        static byte[] Read(string file)
        {
            for (int attempt = 0; ; attempt++)
            {
                try { return File.ReadAllBytes(file); }
                catch (FileNotFoundException) { return null; }
                catch (IOException)
                {
                    if (attempt >= 2) throw;
                    Thread.Sleep(attempt == 0 ? 35 : 90);
                }
            }
        }

        Settings Decode(byte[] bytes)
        {
            if (bytes == null) return null;
            try
            {
                string text = new UTF8Encoding(false, true).GetString(bytes).TrimStart('\uFEFF').Trim();
                if (!text.StartsWith("{") || !text.EndsWith("}")) return null;
                var result = json.Deserialize<Settings>(text);
                if (result == null || (result.Keys != null && result.Keys.Values.Any(b => b == null || String.IsNullOrEmpty(b.Key))))
                    return null;
                return result;
            }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
            catch (FormatException) { return null; }
            catch (OverflowException) { return null; }
            catch (InvalidCastException) { return null; }
        }

        internal Settings Load()
        {
            repair = backupCurrent = Blocked = false;
            Warning = null;
            try
            {
                original = Read(path);
                var value = Decode(original);
                if (value != null) return value;

                var backup = Read(path + ".bak");
                value = Decode(backup);
                if (original == null && backup == null) return null;

                // A malformed file is preserved by File.Replace during repair.
                // Never overwrite an unreadable or malformed backup with defaults.
                if (value == null && backup != null)
                    File.Move(path + ".bak", Archive(path + ".bak"));
                repair = true;
                Warning = value == null ? "손상된 설정을 따로 보관하고 기본값을 불러왔습니다." : "설정 백업을 복원했습니다.";
                return value;
            }
            catch (IOException error) { return Block(error); }
            catch (UnauthorizedAccessException error) { return Block(error); }
        }

        Settings Block(Exception error)
        {
            Blocked = true;
            Warning = LockedMessage;
            log("Settings read: " + error.Message);
            return null;
        }

        static string Archive(string file)
        {
            return file + ".corrupt-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fffffff");
        }

        static void Commit(string file, byte[] contents, bool replace, string preserve)
        {
            string temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    output.Write(contents, 0, contents.Length);
                    output.Flush(true);
                }
                if (replace) File.Replace(temp, file, preserve);
                else File.Move(temp, file);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }

        internal void RequireWritable()
        {
            if (Blocked) throw new InvalidOperationException(LockedMessage);
        }

        internal void Save(Settings settings)
        {
            RequireWritable();
            var next = Encoding.UTF8.GetBytes(json.Serialize(settings));
            bool changed = repair || original == null || !original.SequenceEqual(next);
            if (!changed && backupCurrent) return;
            var current = Read(path);
            if (original == null ? current != null : current == null || !original.SequenceEqual(current))
                throw new IOException("설정 파일이 다른 곳에서 변경되었습니다. 앱을 다시 열어 주세요.");
            if (changed)
            {
                Commit(path, next, original != null, repair && original != null ? Archive(path) : null);
                original = next;
                repair = false;
            }

            // Mirror only bytes committed successfully. An unavailable backup
            // must not invalidate or undo a successful settings change.
            backupCurrent = false;
            try
            {
                var backup = Read(path + ".bak");
                if (backup == null || !backup.SequenceEqual(next))
                    Commit(path + ".bak", next, backup != null, backup != null && Decode(backup) == null ? Archive(path + ".bak") : null);
                backupCurrent = true;
            }
            catch (IOException error) { log("Settings backup: " + error.Message); }
            catch (UnauthorizedAccessException error) { log("Settings backup: " + error.Message); }
        }
    }
}
