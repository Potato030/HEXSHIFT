using System;
using HEXSHIFT.Engine;
class PadTests {
 static void Check(bool ok){if(!ok)throw new Exception("Pad test failed");}
 static void Main(){
  var p=new PadChords();
  int[] scans={82,79,80,81,75,76,77,71,72,73};
  p.Reset(1023,0);
  foreach(int shift in new[]{42,54})for(int n=0;n<=9;n++){
   p.Update(shift,0,16);
   p.Update(shift,3,16);
   Check(p.ShiftDown);
   Check(p.Update(scans[n],2,35)==0);
   Check(p.Update(scans[n],0,35)==96+n);
   Check(p.Held(96+n)&&p.Update(scans[n],0,35)==0);
   p.Update(scans[n],1,35);
   Check(!p.Held(96+n));
   p.Update(shift,1,16);
   Check(!p.ShiftDown);
  }
  foreach(int shift in new[]{16,160,161}){
   p.Reset(258,0);
   p.Update(0,0,shift);
   Check(p.Update(0,0,97)==97&&p.ShiftDown);
   p.Update(0,1,97);
   Check(p.Update(0,0,104)==104&&p.ShiftDown);
   p.Update(0,1,104);
   p.Update(0,1,shift);
   Check(!p.ShiftDown&&p.Update(0,0,97)==97);
   p.Update(0,1,97);
  }
  p.Reset(2,0);
  Check(p.Update(77,0,102)==0);
  Check(p.Update(79,0,97)==97);
  p.Reset(0,0);
  Check(!p.Held(97)&&p.Update(79,0,97)==0);
  Console.WriteLine("Pad chords passed");
 }
}
