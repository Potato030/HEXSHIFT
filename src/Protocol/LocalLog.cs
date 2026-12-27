using System;
using System.IO;
using System.Text;

namespace HEXSHIFT.Engine
{
    static class LocalLog
    {
        internal const int Limit = 1024 * 1024;
        static readonly object gate = new object();

        internal static void Append(string directory, string name, string message)
        {
            lock (gate)
            {
                try
                {
                    var file = Path.Combine(directory, name);
                    if (message.Length > 16384) message = message.Substring(0, 16384) + "…";
                    var entry = Encoding.UTF8.GetBytes(DateTime.Now.ToString("s") + " " + message + Environment.NewLine);
                    var info = new FileInfo(file);
                    if (info.Exists && info.Length + entry.Length > Limit)
                    {
                        // Retain at most one previous file. Trim oversized
                        // logs left by builds that did not have a size cap.
                        using (var input = File.OpenRead(file))
                        using (var previous = File.Create(file + ".1"))
                        {
                            if (input.Length > Limit)
                            {
                                input.Seek(-Limit, SeekOrigin.End);
                                int b;
                                while ((b = input.ReadByte()) >= 0 && b != '\n') { }
                            }
                            input.CopyTo(previous);
                        }
                        using (var fresh = File.Create(file)) fresh.Write(entry, 0, entry.Length);
                    }
                    else
                        using (var output = new FileStream(file, FileMode.Append, FileAccess.Write, FileShare.Read))
                            output.Write(entry, 0, entry.Length);
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }
}
