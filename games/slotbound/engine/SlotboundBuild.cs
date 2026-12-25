using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace HEXSHIFT.Engine.Slotbound
{
    // Steam 4459590, build 27477013. The LÖVE launcher alone doesn't identify the game build.
    sealed class SlotboundBuild : ISlotData
    {
        const string Launcher = "2650C2ED3D4CE224D446EF2B6336D239B4421133232154E5E93E568464604CCA";
        const string Game = "B48361DD282C9FC63014F66C35FFDCC8DA08A99075E417A1D90021BC32674647";
        const string Love = "F8D5D7E976ECC0ECF1870B5FCF4D25CDF9BD3621445A8B8FEA54CB4AD5D79816";
        const string Lua = "94FB3E3D4B1F6ACCE0110E46AADF1ECAB1FA17C4ED1AB34CAEF3C5C2121C208E";

        const uint ReadData = 0x10, QueryInfo = 0x400;
        readonly SafeProcessHandle handle;
        readonly int processId;
        SafeProcessHandle writer;
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool WriteProcessMemory(SafeProcessHandle target, IntPtr dest, byte[] bytes, IntPtr length, out IntPtr written);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool ReadProcessMemory(SafeProcessHandle target, IntPtr source, byte[] result, IntPtr length, out IntPtr read);
        [StructLayout(LayoutKind.Sequential)]
        struct Region
        {
            public long Start, Allocation;
            public uint AllocationProtect, Alignment;
            public long Size;
            public uint State, Protection, Type;
        }
        [DllImport("kernel32.dll")]
        static extern IntPtr VirtualQueryEx(SafeProcessHandle target, IntPtr address, out Region region, IntPtr length);

        static bool Match(string file, string expected)
        {
            using (var input = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "") == expected;
        }

        static bool Same(string a, string b)
        {
            return string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
        }

        public SlotboundBuild(Process game, string path, CancellationToken cancel)
        {
            cancel.ThrowIfCancellationRequested();
            var directory = Path.GetDirectoryName(path);
            var lua = Path.Combine(directory, "lua51.dll");
            var love = Path.Combine(directory, "love.dll");
            bool hasLua = false, hasLove = false;
            if (!Same(game.MainModule.FileName, path) || !Same(path, Path.Combine(directory, "Slotbound.exe")))
                throw new InvalidOperationException("Slotbound 실행 경로를 확인하세요.");
            foreach (ProcessModule module in game.Modules)
            {
                if (Same(module.FileName, lua)) hasLua = true;
                if (Same(module.FileName, love)) hasLove = true;
            }
            if (!hasLua || !hasLove)
                throw new InvalidOperationException("Slotbound 시작 화면에서 연결하세요.");
            if (!Match(path, Launcher) || !Match(lua, Lua) || !Match(love, Love) ||
                !Match(Path.Combine(directory, "Slotbound.dat"), Game))
                throw new InvalidOperationException("현재 설치된 Slotbound 빌드는 지원하지 않습니다.");
            cancel.ThrowIfCancellationRequested();
            processId = game.Id;
            handle = OpenProcess(QueryInfo | ReadData, false, processId);
            if (handle.IsInvalid || game.HasExited)
            {
                handle.Dispose();
                throw new InvalidOperationException("Slotbound에 연결할 수 없습니다.");
            }
        }

        public void Dispose()
        {
            if (writer != null) writer.Dispose();
            handle.Dispose();
        }

        public bool Read(long address, byte[] bytes, int count)
        {
            IntPtr read;
            return address >= 65536 && address < (1L << 47) && count > 0 && count <= bytes.Length &&
                ReadProcessMemory(handle, (IntPtr)address, bytes, (IntPtr)count, out read) && read.ToInt64() == count;
        }


        // Pin the process with a read handle, and acquire a data-write handle only
        // on the first user action. Never write through a retired table or a moved key.
        public bool Commit(SlotField field, ulong value)
        {
            var check = new byte[80];
            if (!SlotReader.ValidAddress(field.Address) || !SlotReader.ValidAddress(field.Owner) ||
                !Read(field.Owner, check, 56)) return false;
            if (field.Nodes == 0)
            {
                if (field.Name != "originite" || field.Owner + 16 != field.Address ||
                    check[9] != 5 || check[10] != 1 || check[11] != 0 ||
                    BitConverter.ToInt64(check, 32) != field.Address) return false;
            }
            else
            {
                long index = field.Address - field.Nodes;
                if (check[9] != 11 || BitConverter.ToInt64(check, 40) != field.Nodes || index < 0 ||
                    index % 24 != 0 || index / 24 > BitConverter.ToInt32(check, 52) ||
                    SlotField.Type(field.Key) != 4 ||
                    SlotReader.Text(this, (long)(field.Key & SlotField.Mask), check) != field.Name) return false;
            }
            bool newBool = SlotField.Type(value) == 1 || SlotField.Type(value) == 2;
            if (field.Name == "enabled" && (!field.Boolean || SlotField.Type(value) != 1)) return false;
            if (!((field.Boolean && newBool) || (field.Tag >= 13 && SlotField.Type(value) >= 13))) return false;
            Region area;
            if (VirtualQueryEx(handle, (IntPtr)field.Address, out area, (IntPtr)Marshal.SizeOf(typeof(Region))) == IntPtr.Zero ||
                area.State != 0x1000 || area.Protection != 4 || area.Type != 0x20000) return false;
            if (writer == null)
            {
                const uint WriteData = 0x20, MemoryOperation = 0x8;
                writer = OpenProcess(WriteData | MemoryOperation, false, processId);
                if (writer.IsInvalid)
                {
                    writer.Dispose();
                    writer = null;
                    throw new InvalidOperationException("Slotbound 값을 변경할 권한이 없습니다.");
                }
            }
            if (!Read(field.Address, check, 16) || BitConverter.ToUInt64(check, 0) != field.Raw ||
                (field.Nodes != 0 && BitConverter.ToUInt64(check, 8) != field.Key)) return false;
            IntPtr written;
            if (!WriteProcessMemory(writer, (IntPtr)field.Address, BitConverter.GetBytes(value), (IntPtr)8, out written)
                || written.ToInt64() != 8)
                throw new IOException("Slotbound 값 변경에 실패했습니다.");
            return true;
        }

        // Only ordinary read/write, private, committed data. Search once when attaching.
        public void Visit(CancellationToken cancel, Action<long, byte[], int> inspect)
        {
            var size = (IntPtr)Marshal.SizeOf(typeof(Region));
            var buffer = new byte[1024 * 1024];
            Region region;
            long cursor = 65536;
            while (cursor < (1L << 47) && VirtualQueryEx(handle, (IntPtr)cursor, out region, size) != IntPtr.Zero)
            {
                cancel.ThrowIfCancellationRequested();
                long next = region.Start + region.Size;
                if (next <= cursor) break;
                if (region.State == 0x1000 && region.Type == 0x20000 && region.Protection == 4)
                {
                    // Retain one header at the chunk boundary.
                    for (var at = region.Start; at < next; at += buffer.Length - 64)
                    {
                        cancel.ThrowIfCancellationRequested();
                        var count = (int)Math.Min(buffer.Length, next - at);
                        if (Read(at, buffer, count)) inspect(at, buffer, count);
                        if (count == next - at) break;
                    }
                }
                cursor = next;
            }
        }
    }
}
