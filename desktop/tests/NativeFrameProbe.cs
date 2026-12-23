using System;using System.Runtime.InteropServices;
class NativeFrameProbe {
 [StructLayout(LayoutKind.Sequential)] struct Point {public int X,Y;}
 [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point p);
 [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h,int index);
 [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr awareness);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 static int Main(string[] args){
  SetProcessDpiAwarenessContext(new IntPtr(-4));
  var hwnd=new IntPtr(long.Parse(args[0]));uint pid;GetWindowThreadProcessId(hwnd,out pid);
  bool visible=IsWindowVisible(hwnd);
  if(pid!=uint.Parse(args[1])||(visible && Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"))throw new Exception("Unexpected fixture window");
  long style=GetWindowLongPtr(hwnd,-16).ToInt64();Console.Write("{\"style\":"+style+",\"visible\":"+(visible?"true":"false")+",\"hits\":[");
  for(int i=2;i<args.Length;i+=2){var point=new Point{X=int.Parse(args[i]),Y=int.Parse(args[i+1])};ClientToScreen(hwnd,ref point);long lp=((point.Y&65535)<<16)|(point.X&65535);IntPtr hit;
   if(SendMessageTimeout(hwnd,0x84,IntPtr.Zero,new IntPtr(lp),2,2000,out hit)==IntPtr.Zero)throw new Exception("NCHITTEST timed out");
   if(i>2)Console.Write(",");Console.Write(hit.ToInt64());
  }Console.WriteLine("]}");return 0;
 }
}
