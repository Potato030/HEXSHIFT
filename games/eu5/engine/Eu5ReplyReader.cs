using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace HEXSHIFT.Engine.Eu5
{
    // One cursor per outstanding request. There is no watcher or idle timer.
    internal sealed class Eu5ReplyReader : IDisposable
    {
        // A replacement can have the same name, creation time and length.
        [StructLayout(LayoutKind.Sequential)]
        struct HandleInfo
        {
            public uint Attributes;
            public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
            public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
        }

        [DllImport("kernel32.dll")]
        static extern bool GetFileInformationByHandle(SafeFileHandle handle, out HandleInfo info);

        readonly string path, ticket;
        readonly byte[] marker;
        readonly byte[] buffer = new byte[32768], line = new byte[4096], checkpoint = new byte[64];
        FileStream log;
        HandleInfo identity;
        long position, until, bytesRead;
        int pending;
        bool skip, truncated, replaced, missing, busy;
        string reply;
        internal long Start { get; private set; }

        internal Eu5ReplyReader(string path, string ticket, bool hello)
        {
            Eu5Widget.CheckTicket(ticket);
            this.path = path;
            this.ticket = ticket;
            marker = Encoding.ASCII.GetBytes("HX5_" + ticket + "_");
            try
            {
                Follow();
                Start = log.Length;
                position = log.Position = Math.Max(0, Start - checkpoint.Length);
                int count = log.Read(buffer, 0, (int)(Start - position));
                Remember(count);
                if (position != Start) Reset();
                else if (count > 0 && buffer[count - 1] != '\n')
                    skip = !(Start == 3 && buffer[0] == 0xef && buffer[1] == 0xbb && buffer[2] == 0xbf);
            }
            catch (IOException e)
            {
                Dispose();
                if (!Transient(e)) throw;
                // Only hello is safe to issue before EU5 creates its log.
                if (!hello) throw new IOException(missing ? "EU5 응답 로그를 찾을 수 없습니다." : "EU5 응답 로그가 잠겨 있습니다.");
                Reset();
            }
            catch { Dispose(); throw; }
        }

        bool Transient(IOException e)
        {
            // File/path not found during a roll, sharing violation or a
            // temporary byte-range lock. Do not mask other I/O failures.
            switch (e.HResult & 0xffff)
            {
                case 2: case 3: missing = true; return true;
                case 32: case 33: busy = true; return true;
                default: return false;
            }
        }

        bool Follow()
        {
            // Disable read-ahead: a buffered pre-truncation suffix is stale.
            var next = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1);
            try
            {
                HandleInfo info;
                if (!GetFileInformationByHandle(next.SafeFileHandle, out info))
                    throw new IOException("EU5 로그 파일을 식별하지 못했습니다.");
                if (log != null && info.Volume == identity.Volume && info.IndexHigh == identity.IndexHigh &&
                    info.IndexLow == identity.IndexLow) return false;
                Eu5LinkFiles.CheckPath(path);
                if (log != null)
                {
                    replaced = true;
                    log.Dispose();
                }
                identity = info;
                log = next;
                next = null;
                Reset();
                return true;
            }
            finally { if (next != null) next.Dispose(); }
        }

        void Reset()
        {
            Start = position = until = 0;
            pending = 0;
            skip = false;
        }

        // Detect truncation followed by rapid regrowth beyond the last offset.
        bool Unchanged()
        {
            int n = (int)Math.Min(position, checkpoint.Length);
            log.Position = position - n;
            if (log.Read(buffer, 0, n) != n) return false;
            for (int i = 0; i < n; ++i)
                if (buffer[i] != checkpoint[checkpoint.Length - n + i]) return false;
            return true;
        }

        void Remember(int count)
        {
            int n = Math.Min(count, checkpoint.Length);
            if (n < checkpoint.Length)
                Buffer.BlockCopy(checkpoint, n, checkpoint, 0, checkpoint.Length - n);
            Buffer.BlockCopy(buffer, count - n, checkpoint, checkpoint.Length - n, n);
            position += count;
        }

        // The final field must begin with this ticket. Avoid allocating
        // strings for unrelated reports even when the game floods the log.
        bool IsCandidate()
        {
            int field = pending;
            while (field > 0 && line[field - 1] != ' ') --field;
            if (field == 0 || field + marker.Length >= pending) return false;
            for (int i = 0; i < marker.Length; ++i)
                if (line[field + i] != marker[i]) return false;
            return true;
        }

        // Split on LF in bytes, so a split UTF-8 character or CRLF is not
        // decoded early. Never treat the suffix of an oversized line as a row.
        void Consume(int count)
        {
            for (int i = 0; i < count; ++i)
            {
                if (pending < line.Length) line[pending++] = buffer[i];
                else skip = true;
                if (buffer[i] != '\n') continue;
                if (!skip && IsCandidate())
                {
                    string row = Encoding.UTF8.GetString(line, 0, pending);
                    if (position - count + i + 1 == pending && row[0] == '\uFEFF') row = row.Substring(1);
                    reply = Eu5Link.Parse(row, ticket, reply);
                }
                pending = 0;
                skip = false;
            }
        }

        bool Drain()
        {
            long length = log.Length;
            if (length < position || !Unchanged())
            {
                truncated = true;
                Reset();
                log.Position = 0;
            }
            // Finish a snapshot before accepting its response, including
            // possible duplicates, but yield between large batches.
            if (until <= position || until > length) until = length;
            long end = Math.Min(until, position + 1024 * 1024);
            while (position < end)
            {
                int n = log.Read(buffer, 0, (int)Math.Min(buffer.Length, end - position));
                if (n == 0) return false;
                Remember(n);
                bytesRead += n;
                Consume(n);
            }
            return position >= until;
        }

        internal string Read()
        {
            try
            {
                // A receipt might be in the renamed file or its successor.
                if (log != null && !Drain()) return null;
                if (Follow() && !Drain()) return null;
            }
            catch (IOException e)
            {
                if (!Transient(e)) throw;
                if (position < until) return null;
            }
            return reply;
        }

        internal TimeoutException Timeout()
        {
            string detail = "응답 없음";
            if (bytesRead > 131072) detail += ", 대량 로그";
            if (truncated) detail += ", 로그 잘림";
            if (replaced) detail += ", 로그 교체";
            if (missing) detail += ", 로그 없음";
            if (busy) detail += ", 로그 잠김";
            return new TimeoutException("EU5 응답 시간 초과 (" + detail + "). 게임 상태를 확인한 뒤 다시 연결하세요.");
        }

        public void Dispose()
        {
            if (log != null) log.Dispose();
            log = null;
        }
    }
}
