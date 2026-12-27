using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace HEXSHIFT.Engine {
 // Windows maps Shift+Num1 to End and can synthesize a Shift release.
 // For affected digits only, route physical non-extended keypad events.
 sealed class PadChords {
  static readonly int[] scans={82,79,80,81,75,76,77,71,72,73};
  readonly HashSet<int> down=new HashSet<int>();
  int shifts;
  public int Digits {get;private set;}
  public bool Handles(int vk){return vk>=96&&vk<=105&&(Digits&(1<<(vk-96)))!=0;}
  public void Reset(int digits,int initialShift){Digits=digits;down.Clear();shifts=initialShift;}
  public void UpdateDigits(int digits){Digits=digits;down.RemoveWhere(vk=>!Handles(vk));}
  public bool ShiftDown {get{return shifts!=0;}}
  public bool Held(int vk){return down.Contains(vk);}
  public int Update(int scan,int flags,int vk){
   if((flags&6)!=0)return 0; // E0/E1: separate navigation keys or simulated Shift
   bool up=(flags&1)!=0;
   // Some input providers report only a virtual Shift key. Track it in packet
   // order: by the time a quick chord is handled, async key state can be up.
   if(scan==0&&(vk==16||vk==160||vk==161))scan=vk==161?54:42;
   if(scan==42||scan==54){
    int side=scan==42?1:2;
    shifts=up?shifts&~side:shifts|side;
    return 0;
   }
   int digit=Array.IndexOf(scans,scan);
   if(scan==0&&vk>=96&&vk<=105)digit=vk-96;
   if(digit<0||!Handles(96+digit))return 0;
   if(up){down.Remove(96+digit);return 0;}
   return down.Add(96+digit)?96+digit:0;
  }
 }

#if !UNIT_TEST
 sealed partial class EngineHost {
  [StructLayout(LayoutKind.Sequential)]
  struct Device {public ushort page,usage; public uint flags; public IntPtr target;}
  // RAWINPUTHEADER is 24 bytes in the x64 engine.
  [StructLayout(LayoutKind.Explicit,Size=40)]
  struct KeyboardPacket {
   [FieldOffset(0)] public uint type;
   [FieldOffset(24)] public ushort scan;
   [FieldOffset(26)] public ushort flags;
   [FieldOffset(30)] public ushort vk;
  }
  [DllImport("user32.dll")]static extern bool RegisterRawInputDevices(ref Device d,uint count,uint size);
  [DllImport("user32.dll")]static extern uint GetRawInputData(IntPtr h,uint cmd,out KeyboardPacket data,ref uint size,uint header);
  readonly PadChords pad=new PadChords();
  bool padActive;
  bool SetPad(int digits){
   if(digits==0&&!padActive)return true;
   if(digits!=0&&padActive&&pad.Digits!=0){pad.UpdateDigits(digits);return true;}
   var d=new Device{page=1,usage=6,flags=digits==0?1u:0x100u,target=digits==0?IntPtr.Zero:keysWindow.Handle};
   bool ok=RegisterRawInputDevices(ref d,1,(uint)Marshal.SizeOf(typeof(Device)));
   padActive=digits==0?!ok:ok;
   pad.Reset(ok?digits:0,digits==0?0:(KeyDown(160)?1:0)|(KeyDown(161)?2:0));
   return ok;
  }
  void PadInput(IntPtr handle){
   if(pad.Digits==0)return;
   if(!HotkeysAllowed()){UnregisterKeys();return;}
   KeyboardPacket packet;uint size=40;
   if(GetRawInputData(handle,0x10000003,out packet,ref size,24)!=40||packet.type!=1)return;
   int vk=pad.Update(packet.scan,packet.flags,packet.vk);
   if(vk==0||KeyDown(91)||KeyDown(92))return;
   int mods=PadMods();
   foreach(var entry in registered){
    if(entry.Value.Vk==vk&&entry.Value.Mod==mods){OnHotkey(entry.Key);return;}
   }
  }
  int PadMods(){return (KeyDown(18)?1:0)|(KeyDown(17)?2:0)|(pad.ShiftDown||KeyDown(16)?4:0);}
 }
#endif
}
