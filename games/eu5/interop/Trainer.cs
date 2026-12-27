using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Security.Cryptography;

namespace HEXSHIFT.Trainer {
 // Only this pre-commit conflict is safe for a fresh, explicit user retry.
 public sealed class ValueChangedBeforeApplyException : InvalidOperationException {
  internal ValueChangedBeforeApplyException() : base("게임 값이 변경 중입니다. 일시정지 후 다시 적용하세요.") {}
  public static void RequireSameValue(long expected,long current){
   if(expected!=current)throw new ValueChangedBeforeApplyException();
  }
 }
 public sealed partial class MemorySession : IDisposable {
  [StructLayout(LayoutKind.Sequential)] struct Region {public IntPtr BaseAddress,AllocationBase;public uint AllocationProtect;public UIntPtr RegionSize;public uint State,Protect,Type;}
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool ReadProcessMemory(IntPtr process,IntPtr address,byte[] buffer,UIntPtr count,out UIntPtr read);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool WriteProcessMemory(IntPtr process,IntPtr address,byte[] buffer,UIntPtr count,out UIntPtr written);
  [DllImport("kernel32.dll",SetLastError=true)] static extern UIntPtr VirtualQueryEx(IntPtr process,IntPtr address,out Region region,UIntPtr size);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  IntPtr handle; readonly Process process; readonly DateTime started; readonly string path;readonly bool readOnly;
  public bool IsReadOnly {get{return readOnly;}}
  internal void RequireWrite(){if(readOnly)throw new InvalidOperationException("읽기 전용 세션에서는 게임을 변경하지 않습니다.");Check();}
  public int Pid {get{return process.Id;}}
  public DateTime Started {get{return started;}}
  public string Executable {get{return path;}}
  public long ModuleBase {get{return process.MainModule.BaseAddress.ToInt64();}}
  public string ImageHash(){using(var file=File.OpenRead(path))using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant();}
  public long DatabaseObject(long databaseRva,int id,long vtableRva,int idOffset) {
   if(id<0)throw new InvalidOperationException("플레이 국가가 아직 정해지지 않았습니다.");
   long database=ReadInt64(ModuleBase+databaseRva);int index=id&0xffffff;
   int count=BitConverter.ToInt32(Read(database+0x3c,4),0);
   if(index>=count||count<1||count>10000000)throw new InvalidOperationException("게임 데이터베이스가 준비되지 않았습니다.");
   long table=ReadInt64(database+0x30),address=ReadInt64(table+index*16L+8);
   if(ReadInt64(address)!=ModuleBase+vtableRva||BitConverter.ToInt32(Read(address+idOffset,4),0)!=id)throw new InvalidOperationException("게임 데이터가 바뀌었습니다. 다시 연결하세요.");
   return address;
  }
  public const string PlayerCountError = "플레이어 수를 확인하세요.";
  public long LocalCountry(long managerRva,long countryDatabaseRva,long playerVtableRva,long countryVtableRva) {
   long manager=ReadInt64(ModuleBase+managerRva),state=ReadInt64(manager+0x18);
   int count=BitConverter.ToInt32(Read(state+0x494,4),0),localId=BitConverter.ToInt32(Read(state+0x4a0,4),0);
   if(count!=1)throw new InvalidOperationException(PlayerCountError);
   long list=ReadInt64(state+0x488),player=ReadInt64(list);
   if(ReadInt64(player)!=ModuleBase+playerVtableRva||BitConverter.ToInt32(Read(player+0x50,4),0)!=localId||(Read(player+0x28,1)[0]&0x20)!=0)throw new InvalidOperationException("현재 로컬 플레이어를 확실하게 식별하지 못했습니다.");
   int countryId=BitConverter.ToInt32(Read(player+0x38,4),0);
   return DatabaseObject(countryDatabaseRva,countryId,countryVtableRva,16);
  }
  public bool IsCountry(long address,long vtableRva,int tagOffset,string tag){try{return ReadInt64(address)==ModuleBase+vtableRva&&Encoding.ASCII.GetString(Read(address+tagOffset,4)).TrimEnd('\0')==tag;}catch{return false;}}
  public MemorySession(int pid,string expectedPath,bool readOnly=false) {
   process=Process.GetProcessById(pid);path=process.MainModule.FileName;
   if(!String.Equals(Path.GetFullPath(path),Path.GetFullPath(expectedPath),StringComparison.OrdinalIgnoreCase)||!String.Equals(Path.GetFileName(path),"eu5.exe",StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("선택한 EU5 실행 파일과 프로세스가 다릅니다.");
   this.readOnly=readOnly;started=process.StartTime.ToUniversalTime();handle=OpenProcess(readOnly?0x410u:0x438u,false,pid);
   if(handle==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
  }
  public void Check() {if(handle==IntPtr.Zero||process.HasExited||process.StartTime.ToUniversalTime()!=started)throw new InvalidOperationException("게임이 종료되거나 세션이 변경되었습니다. 다시 연결하세요.");}
  public byte[] Read(long address,int count) {Check();byte[] bytes=new byte[count];UIntPtr got;if(!ReadProcessMemory(handle,new IntPtr(address),bytes,(UIntPtr)count,out got)||got.ToUInt64()!=(ulong)count)throw new InvalidOperationException("게임 값을 읽을 수 없습니다. 연결을 다시 확인하세요.");return bytes;}
  public long ReadInt64(long address){return BitConverter.ToInt64(Read(address,8),0);}
  public bool Writable(long address) {Region r;return VirtualQueryEx(handle,new IntPtr(address),out r,(UIntPtr)Marshal.SizeOf(typeof(Region)))!=UIntPtr.Zero&&r.State==0x1000&&r.Type==0x20000&&(r.Protect&0x104)==4&&address+8<=r.BaseAddress.ToInt64()+(long)r.RegionSize.ToUInt64();}
  public long AddFixed(long address,long scale,decimal delta,decimal floor,decimal ceiling) {return WriteFixed(address,scale,delta,floor,ceiling,false);}
  public long SetFixed(long address,long scale,decimal target,decimal floor,decimal ceiling) {return WriteFixed(address,scale,target,floor,ceiling,true);}
  long WriteFixed(long address,long scale,decimal input,decimal floor,decimal ceiling,bool absolute) {
   RequireWrite();if(!Writable(address))throw new InvalidOperationException("검증한 쓰기 가능한 게임 데이터가 아닙니다.");
   long old=ReadInt64(address);decimal current=(decimal)old/scale;
   if(current<floor||current>ceiling)throw new InvalidOperationException("현재 값이 유효 범위를 벗어났습니다. 주소를 다시 확인하세요.");
   decimal target=Math.Max(floor,Math.Min(ceiling,absolute?input:current+input));long value=checked((long)(target*scale));
   ValueChangedBeforeApplyException.RequireSameValue(old,ReadInt64(address));
   UIntPtr written;if(!WriteProcessMemory(handle,new IntPtr(address),BitConverter.GetBytes(value),(UIntPtr)8,out written)||written.ToUInt64()!=8)throw new Win32Exception(Marshal.GetLastWin32Error());
   long actual=ReadInt64(address);if(actual!=value)throw new InvalidOperationException("쓰기 후 값이 일치하지 않습니다. 게임에서 확인하세요.");return actual;
  }
  public void Dispose(){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}process.Dispose();}
 }
}
