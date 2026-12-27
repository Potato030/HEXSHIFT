using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace HEXSHIFT.Engine.Eu5
{
    // Resolve the active location detail view inside EU5. The renderer can
    // request this mode but cannot supply a location name or an identifier.
    internal sealed class Eu5Location
    {
        internal readonly string Id, Tag;
        Eu5Location(string id, string tag) { Id = id; Tag = tag; }

        internal static string Lookup(string ticket)
        {
            Eu5Widget.CheckTicket(ticket);
            const string id = "ToString_int32(THIS.GetLocation.GetId)";
            const string selected = "IsLateralViewOpenedWithParams('location',Concatenate('location = '," + id + "))";
            string row = "Concatenate('HX5_" + ticket + "_land_',Concatenate(" + id + ",Concatenate('_',THIS.GetLocation.GetTag)))";
            return "hidden_effect = { every_owned_location = { limit = { owner = root controller = root }\n" +
                "debug_log = \"[Select_CString(" + selected + "," + row + ",'')]\"\n} }\n";
        }

        internal static Eu5Location Parse(string tail, string ticket)
        {
            string source = Regex.Escape(Eu5LinkFiles.RunFile(ticket));
            string pattern = @"(?m)^\[[^\]\r\n]{1,64}\]\[jomini_effect_impl\.cpp:\d+\]: run/" +
                source + @":\d+: HX5_" + ticket + @"_([^\r\n]*)\r?\n";
            Eu5Location found = null;
            bool complete = false;
            foreach (Match row in Regex.Matches(tail, pattern))
            {
                string value = row.Groups[1].Value;
                if (complete) throw new InvalidDataException("지점 확인 응답이 중복되었습니다.");
                if (value == "scanned") { complete = true; continue; }
                Match loc = Regex.Match(value, @"\Aland_([1-9][0-9]{0,5})_([A-Za-z][A-Za-z0-9_]{0,63})\z");
                if (!loc.Success || found != null) throw new InvalidDataException("선택한 지점을 다시 확인하세요.");
                found = new Eu5Location(loc.Groups[1].Value, loc.Groups[2].Value);
            }
            if (!complete) return null;
            if (found == null) throw new InvalidOperationException("직접 소유하고 통제하는 자국 지점을 선택하세요.");
            return found;
        }

        // Only inspect new output for this particular request. The game copies
        // the terminal error_log receipt to debug.log after the selected row.
        internal static async Task<Eu5Location> Resolve(string errorLog, Func<string, Task<string>> request,
            CancellationToken cancellation)
        {
            string path = Path.Combine(Path.GetDirectoryName(errorLog), "debug.log");
            Eu5LinkFiles.CheckPath(path);
            string ticket = Eu5Widget.Ticket();
            using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                long start = file.Seek(0, SeekOrigin.End);
                Eu5Link.CheckReply("pick_location", 0, await request(ticket));
                using (var tail = new MemoryStream())
                {
                    var buffer = new byte[16384];
                    for (int attempt = 0; attempt < 12; ++attempt)
                    {
                        cancellation.ThrowIfCancellationRequested();
                        long length = file.Length;
                        if (length < file.Position || length - start > 8 * 1024 * 1024) break;
                        if (length > file.Position)
                        {
                            // Read a bounded byte snapshot. A UTF-8 character or the
                            // receipt itself may be split between game log flushes.
                            while (file.Position < length)
                            {
                                int n = file.Read(buffer, 0, (int)Math.Min(buffer.Length, length - file.Position));
                                if (n == 0) break;
                                tail.Write(buffer, 0, n);
                            }
                            Eu5Location result = Parse(Encoding.UTF8.GetString(tail.GetBuffer(), 0, (int)tail.Length), ticket);
                            if (result != null) return result;
                        }
                        await Task.Delay(40, cancellation);
                    }
                }
            }
            throw new InvalidOperationException("지점을 확인하지 못했습니다. 지도에서 다시 선택하세요.");
        }
    }
}
