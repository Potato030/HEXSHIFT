using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

namespace HEXSHIFT.Trainer {
 // This adapter runs ONLY inside the game's existing AdjustMorale task. It does not
 // call engine mutation routines from a new thread or use an internal script mod.
 public static class MoraleCode {
  public const long CallRva=0x3964b13, OriginalRva=0x3498ec0, ManagerRva=0xfaeae78;
  public const long PlayerVtableRva=0xcbb2a88, UnitVtableRva=0xc852f18;
  public const string Hash="db67accac67ad607add20861e416c174f07192645831182f6dd96b2f46fbcb33";
  public static byte[] OriginalCall {get{return new byte[]{0xe8,0xa8,0x43,0xb3,0xff};}}
  public static byte[] RelativeCall(long site,long destination){var b=new byte[5];b[0]=0xe8;Array.Copy(BitConverter.GetBytes(checked((int)(destination-site-5))),0,b,1,4);return b;}
  sealed class Code {
   public readonly List<byte> Bytes=new List<byte>();readonly List<int> exits=new List<int>();
   public void Put(params byte[] b){Bytes.AddRange(b);}public void Q(long v){Put(BitConverter.GetBytes(v));}
   public void EndIf(byte condition){Put(0x0f,condition);exits.Add(Bytes.Count);Put(0,0,0,0);}
   public void Finish(){foreach(int p in exits){var b=BitConverter.GetBytes(Bytes.Count-p-4);for(int i=0;i<4;i++)Bytes[p+i]=b[i];}}
  }
  // state: enabled:int32, countryId:int32, leaseUntil:uint64, hits:int64.
  public static byte[] Build(long original,long managerGlobal,long playerVtable,long unitVtable,long state,long clock){
   var c=new Code();
   c.Put(0x48,0x83,0xec,0x38,0x48,0x89,0x4c,0x24,0x20,0x48,0x89,0x54,0x24,0x28);
   c.Put(0x48,0xb8);c.Q(original);c.Put(0xff,0xd0,0x48,0x89,0x44,0x24,0x30);
   c.Put(0x48,0xb8);c.Q(clock);c.Put(0xff,0xd0); // GetTickCount64; no game-thread state used.
   c.Put(0x49,0xba);c.Q(state);c.Put(0x41,0x83,0x3a,1);c.EndIf(0x85);
   c.Put(0x49,0x3b,0x42,8);c.EndIf(0x87); // expired lease -> original result
   c.Put(0x48,0x8b,0x4c,0x24,0x20,0x49,0xb8);c.Q(unitVtable);
   c.Put(0x4c,0x39,1);c.EndIf(0x85);
   c.Put(0x80,0xb9,0x46,0x0a,0,0,1);c.EndIf(0x85); // army, never navy
   c.Put(0x49,0xbb);c.Q(managerGlobal);c.Put(0x4d,0x8b,0x1b,0x4d,0x85,0xdb);c.EndIf(0x84);
   c.Put(0x4d,0x8b,0x5b,0x18,0x4d,0x85,0xdb);c.EndIf(0x84);
   c.Put(0x41,0x83,0xbb,0x94,4,0,0,1);c.EndIf(0x85); // one player
   c.Put(0x45,0x8b,0x8b,0xa0,4,0,0,0x4d,0x8b,0x9b,0x88,4,0,0,0x4d,0x85,0xdb);c.EndIf(0x84);
   c.Put(0x4d,0x8b,0x1b,0x4d,0x85,0xdb);c.EndIf(0x84);
   c.Put(0x49,0xb8);c.Q(playerVtable);c.Put(0x4d,0x39,3);c.EndIf(0x85);
   c.Put(0x45,0x39,0x4b,0x50);c.EndIf(0x85);
   c.Put(0x41,0xf6,0x43,0x28,0x20);c.EndIf(0x85); // observer
   c.Put(0x45,0x8b,0x4b,0x38,0x45,0x3b,0x4a,4);c.EndIf(0x85); // same connected country
   c.Put(0x44,0x39,0x89,0x28,9,0,0);c.EndIf(0x85); // player-owned unit
   c.Put(0x48,0x8b,0x54,0x24,0x28,0x48,0xc7,2,0xa0,0x86,1,0); // 1.0 recovery fraction
   c.Put(0xf0,0x49,0xff,0x42,0x10); // count actual eligible task executions
   c.Finish();c.Put(0x48,0x8b,0x44,0x24,0x30,0x48,0x83,0xc4,0x38,0xc3);
   return c.Bytes.ToArray();
  }
 }

 public sealed partial class MemorySession {
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr VirtualAllocEx(IntPtr p,IntPtr address,UIntPtr size,uint type,uint protect);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool VirtualProtectEx(IntPtr p,IntPtr address,UIntPtr size,uint protect,out uint old);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool FlushInstructionCache(IntPtr p,IntPtr address,UIntPtr size);
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenThread(uint access,bool inherit,uint id);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint SuspendThread(IntPtr thread);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetThreadContext(IntPtr thread,IntPtr context);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
  [DllImport("kernel32.dll",CharSet=CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr module,string name);
  [DllImport("kernel32.dll")] internal static extern ulong GetTickCount64();
  internal void WriteBytes(long address,byte[] bytes){RequireWrite();UIntPtr written;if(!WriteProcessMemory(handle,new IntPtr(address),bytes,(UIntPtr)bytes.Length,out written)||written.ToUInt64()!=(ulong)bytes.Length)throw new Win32Exception(Marshal.GetLastWin32Error());}
  internal long RemoteClock(){long address=GetProcAddress(GetModuleHandle("kernel32.dll"),"GetTickCount64").ToInt64();using(var own=Process.GetCurrentProcess()){foreach(ProcessModule m in own.Modules)if(address>=m.BaseAddress.ToInt64()&&address<m.BaseAddress.ToInt64()+m.ModuleMemorySize){foreach(ProcessModule target in process.Modules)if(String.Equals(m.FileName,target.FileName,StringComparison.OrdinalIgnoreCase))return target.BaseAddress.ToInt64()+address-m.BaseAddress.ToInt64();}}throw new InvalidOperationException("게임의 시간 함수를 확인하지 못했습니다.");}
  internal long AllocateNear(long site){RequireWrite();for(long distance=0x10000;distance<0x70000000;distance+=0x10000){foreach(int sign in new[]{1,-1}){long candidate=(site&~0xffffL)+sign*distance;if(candidate<0x10000)continue;Region region;if(VirtualQueryEx(handle,new IntPtr(candidate),out region,(UIntPtr)Marshal.SizeOf(typeof(Region)))==UIntPtr.Zero||region.State!=0x10000||region.RegionSize.ToUInt64()<8192)continue;var p=VirtualAllocEx(handle,new IntPtr(candidate),(UIntPtr)8192,0x3000,4);if(p!=IntPtr.Zero)return p.ToInt64();}}throw new InvalidOperationException("사기 트레이너 공간을 확보하지 못했습니다.");}
  internal void SealCode(long address,int length){RequireWrite();uint old;if(!VirtualProtectEx(handle,new IntPtr(address),(UIntPtr)4096,0x20,out old)||!FlushInstructionCache(handle,new IntPtr(address),(UIntPtr)length))throw new Win32Exception(Marshal.GetLastWin32Error());}
  // Only a pinned five-byte CALL is replaced. All target threads are suspended and
  // their IPs checked. No game allocator/function is called while they are paused.
  internal void ReplaceCall(long site,byte[] before,byte[] after){RequireWrite();
   if(before.Length!=5||after.Length!=5)throw new ArgumentException("CALL size");
   var stopped=new Dictionary<int,IntPtr>();IntPtr storage=Marshal.AllocHGlobal(1248);long aligned=(storage.ToInt64()+15)&~15L;var ctx=new IntPtr(aligned);
   try{bool stable=false;for(int pass=0;pass<4;pass++){process.Refresh();var ids=process.Threads.Cast<ProcessThread>().Select(t=>t.Id).ToArray();bool added=false;foreach(int id in ids){if(stopped.ContainsKey(id))continue;IntPtr thread=OpenThread(0x1a,false,(uint)id);if(thread==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());if(SuspendThread(thread)==uint.MaxValue){CloseHandle(thread);throw new Win32Exception(Marshal.GetLastWin32Error());}stopped.Add(id,thread);added=true;}if(!added){stable=true;break;}}if(!stable)throw new InvalidOperationException("게임 스레드가 변경 중입니다. 다시 시도하세요.");
    foreach(var thread in stopped.Values){Marshal.WriteInt32(ctx,48,0x100001);if(!GetThreadContext(thread,ctx))throw new Win32Exception(Marshal.GetLastWin32Error());long ip=Marshal.ReadInt64(ctx,248);if(ip>site&&ip<site+5)throw new InvalidOperationException("게임이 변경할 명령을 실행 중입니다. 다시 시도하세요.");}
    if(!Read(site,5).SequenceEqual(before))throw new InvalidOperationException("다른 트레이너가 같은 위치를 변경했습니다.");uint old;if(!VirtualProtectEx(handle,new IntPtr(site),(UIntPtr)5,0x40,out old))throw new Win32Exception(Marshal.GetLastWin32Error());
    try{try{WriteBytes(site,after);if(!Read(site,5).SequenceEqual(after))throw new InvalidOperationException("트레이너 연결 확인 실패");}catch{WriteBytes(site,before);throw;}finally{if(!FlushInstructionCache(handle,new IntPtr(site),(UIntPtr)5))throw new Win32Exception(Marshal.GetLastWin32Error());}}finally{uint ignored;if(!VirtualProtectEx(handle,new IntPtr(site),(UIntPtr)5,old,out ignored))throw new Win32Exception(Marshal.GetLastWin32Error());}
   }finally{foreach(var thread in stopped.Values){ResumeThread(thread);CloseHandle(thread);}Marshal.FreeHGlobal(storage);}
  }
 }

 public sealed class MoraleHook : IDisposable {
  readonly MemorySession memory;readonly long block,site,state;readonly byte[] patch;bool disposed;
  public bool Enabled {get;private set;}
  public long Hits {get{return memory.ReadInt64(state+16);}}
  static readonly byte[] Marker=Encoding.ASCII.GetBytes("YH_MORALE_V1\0\0\0\0\0");
  public MoraleHook(MemorySession session,int countryId){
   memory=session;if(session.ImageHash()!=MoraleCode.Hash)throw new InvalidOperationException("지원하지 않는 EU5 버전입니다.");
   site=memory.ModuleBase+MoraleCode.CallRva;long clock=memory.RemoteClock();byte[] current=memory.Read(site,5);
   if(current.SequenceEqual(MoraleCode.OriginalCall)){
    block=memory.AllocateNear(site);state=block+4096;
    byte[] code=MoraleCode.Build(memory.ModuleBase+MoraleCode.OriginalRva,memory.ModuleBase+MoraleCode.ManagerRva,memory.ModuleBase+MoraleCode.PlayerVtableRva,memory.ModuleBase+MoraleCode.UnitVtableRva,state,clock);
    memory.WriteBytes(block,Marker);memory.WriteBytes(block+256,code);memory.SealCode(block,256+code.Length);
    patch=MoraleCode.RelativeCall(site,block+256);memory.ReplaceCall(site,current,patch);
   }else{
    if(current[0]!=0xe8)throw new InvalidOperationException("사기 회복 코드가 변경되어 있습니다.");block=site+5+BitConverter.ToInt32(current,1)-256;state=block+4096;
    byte[] expected=MoraleCode.Build(memory.ModuleBase+MoraleCode.OriginalRva,memory.ModuleBase+MoraleCode.ManagerRva,memory.ModuleBase+MoraleCode.PlayerVtableRva,memory.ModuleBase+MoraleCode.UnitVtableRva,state,clock);
    if(!memory.Read(block,Marker.Length).SequenceEqual(Marker)||!memory.Read(block+256,expected.Length).SequenceEqual(expected))throw new InvalidOperationException("다른 사기 트레이너가 연결되어 있습니다.");patch=current;
   }
   memory.WriteBytes(state,BitConverter.GetBytes(0));memory.WriteBytes(state+4,BitConverter.GetBytes(countryId));
  }
  public void SetEnabled(bool enabled){if(disposed)throw new ObjectDisposedException("MoraleHook");if(enabled){memory.WriteBytes(state+8,BitConverter.GetBytes(MemorySession.GetTickCount64()+3000));memory.WriteBytes(state,BitConverter.GetBytes(1));}else memory.WriteBytes(state,BitConverter.GetBytes(0));Enabled=enabled;}
  public void Pulse(){if(Enabled)memory.WriteBytes(state+8,BitConverter.GetBytes(MemorySession.GetTickCount64()+3000));}
  public void Dispose(){if(disposed)return;disposed=true;Enabled=false;try{memory.WriteBytes(state,BitConverter.GetBytes(0));memory.ReplaceCall(site,patch,MoraleCode.OriginalCall);}finally{ // Keep the 8 KiB allocation: an already-running getter can still return here.
    // Disabled and expired state is inert; the OS reclaims it when EU5 exits.
   }}
 }
}
