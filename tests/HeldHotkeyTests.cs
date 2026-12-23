using System;
using HEXSHIFT.Engine;
class HeldHotkeyTests {
 static int checks;
 static void Check(bool value,string name){checks++;if(!value)throw new Exception(name);}
 static void Main(){
  var h=new HeldHotkey();
  Check(HeldHotkey.CanRepeat("number")&&HeldHotkey.CanRepeat("action"),"one-shot actions repeat");
  Check(!HeldHotkey.CanRepeat("modifier")&&!HeldHotkey.CanRepeat("toggle"),"toggles never repeat");
  h.Press(1,true,0);Check(!h.Poll(399,true,true,false),"short tap has no repeat");
  Check(h.Poll(400,true,true,false),"first repeat after delay");
  Check(!h.Poll(599,true,true,false)&&h.Poll(600,true,true,false),"repeat cadence");
  Check(!h.Poll(800,false,true,false)&&h.Id==0,"release cancels");
  Check(!h.Poll(1000,true,true,false),"no restart without keydown");
  h.Press(1,true,0);Check(!h.Poll(400,true,false,false)&&h.Id==0,"focus loss or detach cancels");
  h.Press(1,true,0);Check(!h.Poll(1000,true,true,true),"busy action never overlaps");
  h.Completed(1,1000);Check(!h.Poll(1199,true,true,false)&&h.Poll(1200,true,true,false),"wait after completion; no backlog");
  h.Press(1,true,0);Check(!h.Poll(1000,false,true,true)&&h.Id==0,"release while busy cancels");
  h.Completed(1,2000);Check(!h.Poll(2500,true,true,false),"completion cannot resurrect release");
  h.Press(1,true,0);h.Stop();Check(!h.Poll(1000,true,true,false),"error or rebinding cancels");
  h.Press(2,false,0);Check(!h.Poll(1000,true,true,false),"toggle press remains single shot");
  Console.WriteLine("Held hotkey: "+checks+" checks passed; no Windows input or game access.");
 }
}
