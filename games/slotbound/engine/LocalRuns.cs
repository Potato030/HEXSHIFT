using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace HEXSHIFT.Engine.Slotbound
{
    // Game processes do not share the leaderboard preference. Recognize a
    // campaign continued on this PC without storing its ID or editing its save.
    sealed class LocalRuns
    {
        readonly string path;
        readonly HashSet<string> hashes = new HashSet<string>(StringComparer.Ordinal);

        internal LocalRuns(string directory)
        {
            path = Path.Combine(directory, "slotbound-local-runs.txt");
            try
            {
                foreach (var line in File.ReadLines(path))
                {
                    if (line.Length != 64 || !Array.TrueForAll(line.ToCharArray(), Uri.IsHexDigit))
                        throw new InvalidDataException("Slotbound의 로컬 회차 기록을 확인할 수 없습니다.");
                    hashes.Add(line.ToUpperInvariant());
                }
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }

        internal static string Fingerprint(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(id))).Replace("-", "");
        }

        internal bool Contains(string hash) { return hash != null && hashes.Contains(hash); }

        internal void Remember(string hash)
        {
            if (hash == null)
                throw new InvalidOperationException("캠페인 회차를 확인할 수 없어 적용을 중단했습니다.");
            if (hashes.Contains(hash)) return;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var bytes = Encoding.ASCII.GetBytes(hash + "\n");
            using (var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.Read))
            {
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush(true);
            }
            hashes.Add(hash);
        }
    }
}
