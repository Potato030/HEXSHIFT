using System;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace HEXSHIFT.Trainer {
 public sealed class NativeActionClient {
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr LoadLibrary(string path);
  [DllImport("kernel32.dll",CharSet=CharSet.Ansi,SetLastError=true)]static extern IntPtr GetProcAddress(IntPtr module,string name);
  [DllImport("kernel32.dll")]static extern bool FreeLibrary(IntPtr module);
  [DllImport("user32.dll",SetLastError=true)]static extern IntPtr SetWindowsHookEx(int kind,IntPtr procedure,IntPtr module,uint thread);
  [DllImport("user32.dll",SetLastError=true)]static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll",SetLastError=true)]static extern bool PostThreadMessage(uint thread,uint message,UIntPtr wp,IntPtr lp);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern uint RegisterWindowMessage(string name);
  [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
  bool uncertain;
  readonly object pendingLock=new object();MemoryMappedViewAccessor pending;int pendingOperation;
  public bool CancelPending(int operation=0){lock(pendingLock){return pending!=null&&(operation==0||pendingOperation==operation)&&CancelQueued(pending)==1;}}
  public string Execute(MemorySession memory,string dll,int operation,int country,int modifier=0,long valueRaw=0,CancellationToken cancel=default(CancellationToken)){
   cancel.ThrowIfCancellationRequested();
   memory.RequireWrite();if(uncertain)throw new InvalidOperationException("이전 동작 결과를 확인하지 못했습니다. 중복 실행을 막기 위해 게임과 HEXSHIFT를 다시 실행한 후 테스트하세요.");
   if(operation<1||operation>5)throw new ArgumentOutOfRangeException("operation");
   if(memory.ImageHash()!=MoraleCode.Hash)throw new InvalidOperationException("지원하지 않는 EU5 버전입니다.");
   using(var game=Process.GetProcessById(memory.Pid)){uint pid;uint thread=GetWindowThreadProcessId(game.MainWindowHandle,out pid);if(thread==0||pid!=(uint)memory.Pid)throw new InvalidOperationException("게임 창의 실행 스레드를 찾지 못했습니다.");return Send(game,dll,thread,operation,country,modifier,valueRaw,cancel);}
  }
  // Dedicated fixed presets for the verified single-player EU4 build.
  public void RecruitEu4(int gameId,long started,int nation,string tag,bool admiral,CancellationToken cancel){
   cancel.ThrowIfCancellationRequested();
   if(uncertain)throw new InvalidOperationException("이전 동작 결과를 확인하지 못했습니다. 명단을 확인하고 게임과 HEXSHIFT를 다시 실행하세요.");
   if(nation<0||nation>=16384||tag==null||!System.Text.RegularExpressions.Regex.IsMatch(tag,"^[A-Z][A-Z0-9]{2}$"))
    throw new ArgumentException("국가 정보 오류");
   using(var game=Process.GetProcessById(gameId)){
    if(game.StartTime.ToUniversalTime().Ticks!=started||!String.Equals(game.ProcessName,"eu4",StringComparison.OrdinalIgnoreCase))
     throw new InvalidOperationException("EU4를 다시 연결하세요.");
    using(var file=File.OpenRead(game.MainModule.FileName))
    using(var sha=System.Security.Cryptography.SHA256.Create()){
     if(BitConverter.ToString(sha.ComputeHash(file)).Replace("-","")!="9AD3EFE1AF169F40EE577F9DAE5DEBBC87AF6FB8B5450FB345EBF110DC4D771A")
      throw new InvalidOperationException("EU4 1.37.5.0 전용입니다.");
    }
    uint pid;uint thread=GetWindowThreadProcessId(game.MainWindowHandle,out pid);
    if(thread==0||pid!=(uint)gameId)throw new InvalidOperationException("EU4 창을 확인하세요.");
    string dll=Path.Combine(Path.GetDirectoryName(typeof(NativeActionClient).Assembly.Location),"HEXSHIFT.Native.dll");
    int expected=tag[0]|tag[1]<<8|tag[2]<<16;
    Send(game,dll,thread,admiral?402:401,nation,expected,0,cancel);
   }
  }
  internal string Send(Process target,string dll,uint thread,int operation,int country,int modifier=0,long valueRaw=0,CancellationToken cancel=default(CancellationToken)){
   cancel.ThrowIfCancellationRequested();
   if(!File.Exists(dll))throw new FileNotFoundException("네이티브 트레이너 DLL이 없습니다.",dll);
   uint nonce=BitConverter.ToUInt32(Guid.NewGuid().ToByteArray(),0)|1U;string name="Local\\HEXSHIFT.Action."+target.Id+"."+nonce.ToString("x8");
   using(var map=MemoryMappedFile.CreateNew(name,2096))using(var view=map.CreateViewAccessor()){
    view.Write(0,0x59484338);view.Write(4,2);view.Write(8,target.Id);view.Write(12,nonce);view.Write(20,operation);view.Write(24,country);view.Write(2080,modifier);view.Write(2088,valueRaw);view.Write(16,1);
    IntPtr module=LoadLibrary(Path.GetFullPath(dll));if(module==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());IntPtr hook=IntPtr.Zero;
    CancellationTokenRegistration registration=default(CancellationTokenRegistration);
    try{lock(pendingLock){if(pending!=null)throw new InvalidOperationException("이전 게임 요청을 처리 중입니다.");pending=view;pendingOperation=operation;}registration=cancel.Register(()=>CancelQueued(view));cancel.ThrowIfCancellationRequested();IntPtr proc=GetProcAddress(module,"YhActionHook");if(proc==IntPtr.Zero)throw new InvalidOperationException("트레이너 DLL 내 동작 함수를 찾지 못했습니다.");hook=SetWindowsHookEx(3,proc,module,thread);if(hook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
     uint message=RegisterWindowMessage("HEXSHIFT.NativeActions.v2");if(message==0||!PostThreadMessage(thread,message,(UIntPtr)nonce,IntPtr.Zero))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
     var watch=Stopwatch.StartNew();while(watch.ElapsedMilliseconds<30000){if(target.HasExited)throw new InvalidOperationException("게임이 종료되어 동작 결과를 확인하지 못했습니다.");int state=view.ReadInt32(16);if(state==5)throw new OperationCanceledException("대기 중인 게임 요청을 취소했습니다.");if(state==3||state==4){byte[] bytes=new byte[2048];view.ReadArray(32,bytes,0,bytes.Length);string result=Encoding.UTF8.GetString(bytes).TrimEnd('\0');if(state==4){if(view.ReadUInt32(28)==6)uncertain=true;throw new InvalidOperationException("게임 동작 오류 "+view.ReadUInt32(28)+": "+result);}return result;}Thread.Sleep(25);}
     int previous=CancelQueued(view);if(previous==1)throw new InvalidOperationException("게임이 요청을 받지 않아 취소했습니다. 게임 창이 응답하는지 확인하세요.");uncertain=true;throw new InvalidOperationException("게임 동작 결과가 아직 도착하지 않았습니다. 중복 적용하지 말고 게임 상태를 확인하세요.");
    }finally{registration.Dispose();lock(pendingLock){CancelQueued(view);if(Object.ReferenceEquals(pending,view))pending=null;}if(hook!=IntPtr.Zero)UnhookWindowsHookEx(hook);FreeLibrary(module);}
   }
  }
  static unsafe int CancelQueued(MemoryMappedViewAccessor view){byte* p=null;view.SafeMemoryMappedViewHandle.AcquirePointer(ref p);try{return Interlocked.CompareExchange(ref *(int*)(p+view.PointerOffset+16),5,1);}finally{view.SafeMemoryMappedViewHandle.ReleasePointer();}}
 }
}
