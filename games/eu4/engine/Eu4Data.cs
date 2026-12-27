using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
namespace HEXSHIFT.Engine {
 sealed partial class Eu4Data : IDisposable {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access,bool inherit,int pid);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h,IntPtr a,byte[] data,int size,out IntPtr count);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  IntPtr handle;
  readonly long image;
  internal Eu4Data(Process process,bool write) {
   var module=process.MainModule;
   using(var file=File.OpenRead(module.FileName))
   using(var sha=SHA256.Create()){
    if(BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant()!="9ad3efe1af169f40ee577f9dae5debbc87af6fb8b5450fb345ebf110dc4d771a")
     throw new InvalidOperationException("EU4 1.37.5.0 지원 빌드와 일치하지 않습니다.");
   }
   image=module.BaseAddress.ToInt64();
   handle=OpenProcess(write?0x38:0x10,false,process.Id);
   if(handle==IntPtr.Zero)throw new InvalidOperationException("EU4 접근 권한을 확인하세요.");
  }
  public void Dispose(){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}}
  byte[] Read(long addr,int size){
   var data=new byte[size];IntPtr count;
   if(addr<65536||!ReadProcessMemory(handle,(IntPtr)addr,data,size,out count)||count.ToInt64()!=size)
    throw new GameLoadingException("EU4 국가 정보를 읽지 못했습니다. 저장 게임을 불러온 뒤 다시 연결하세요.");
   return data;
  }
  long Ptr(long addr){return BitConverter.ToInt64(Read(addr,8),0);}
  internal int Value(long addr){return BitConverter.ToInt32(Read(addr,4),0);}
  internal static void RequireLoadedCountry(int value){
   if(value<=0)throw new GameLoadingException("플레이할 국가를 불러오세요.");
  }
  internal long Player(out string tag){
   long game=Ptr(image+0x233fe78), countries=Ptr(image+0x233d8d0);
   long start=Ptr(game+0x1d48),size=Ptr(game+0x1d50)-start;
   if(size<4||size>65536||size%4!=0)throw new GameLoadingException("EU4 국가 목록을 확인할 수 없습니다.");
   byte[] flags=Read(start,(int)size);
   int index=-1;
   for(int i=0;i<flags.Length;i+=4)if(BitConverter.ToInt32(flags,i)!=0){
    if(index!=-1)throw new InvalidOperationException("플레이 국가가 여러 개입니다.");
    index=i/4;
   }
   if(index<0)throw new GameLoadingException("플레이 국가를 찾지 못했습니다.");
   long player=Ptr(Ptr(countries+0x118)+8*index);
   byte[] id=Read(player+0x20,8);
   tag=Encoding.ASCII.GetString(id,0,3);
   if(BitConverter.ToInt16(id,4)!=index||!System.Text.RegularExpressions.Regex.IsMatch(tag,"^[A-Z][A-Z0-9]{2}$")||id[7]==0)throw new InvalidOperationException("국가 식별 불일치");
   RequireLoadedCountry(Value(player+0x1fc8));
   return player;
  }

  [DllImport("kernel32.dll")] static extern bool WriteProcessMemory(IntPtr h,IntPtr a,byte[] data,int size,out IntPtr count);
  internal sealed class Field {
   internal readonly int Offset,Scale,Min,Max;
   internal readonly bool Absolute;
   internal Field(int offset,int scale,int min,int max,bool absolute=false){
    Offset=offset;Scale=scale;Min=min;Max=max;Absolute=absolute;
   }
   internal int Target(int before,decimal amount){
    if(before<Min||before>Max||amount!=decimal.Truncate(amount))throw new InvalidOperationException("수치 범위를 확인하세요.");
    decimal result=(Absolute?0:before)+amount*Scale;
    return (int)Math.Max(Min,Math.Min(Max,result));
   }
   internal decimal Display(int raw){return raw/(decimal)Scale;}
  }
  // EU4 1.37.5.0. Powers are integers. Other fields use thousandths;
  // manpower is stored as thousandths of a thousand soldiers.
  internal static Field Resource(string id){
   switch(id){
    case "EU4_cash":return new Field(0xbb0,1000,-2000000000,2000000000);
    case "EU4_manpower":return new Field(0xdb8,1000,0,2000000000);
    case "EU4_sailors":return new Field(0xdc0,1000,0,2000000000);
    case "EU4_pp":return new Field(0x227c,1000,0,100000);
    case "EU4_adm":return new Field(0x260,1,-999,9999);
    case "EU4_dip":return new Field(0x264,1,-999,9999);
    case "EU4_mil":return new Field(0x268,1,-999,9999);
    case "EU4_prestige":return new Field(0xcf8,1000,-100000,100000);
    case "EU4_stability":return new Field(0xbd8,1000,-3000,3000);
    case "EU4_legitimacy":return new Field(0x1090,1000,0,100000,true);
    case "EU4_corrupt":return new Field(0xed0,1000,0,100000,true);
    case "EU4_inflation":return new Field(0xbd4,1000,0,2000000000);
    case "EU4_exhaust":return new Field(0xd10,1000,0,20000);
    default:throw new ArgumentException("지원하지 않는 EU4 자원입니다.");
   }
  }
  internal void Check(long expected,string tag){
   string actual;
   if(Player(out actual)!=expected||actual!=tag)throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");
  }
  internal string Change(long player,string tag,string id,decimal amount){
   var field=Resource(id);
   Check(player,tag);
   long address=player+field.Offset;
   int before=Value(address),target=field.Target(before,amount);
   Check(player,tag);
   if(Value(address)!=before)throw new InvalidOperationException("수치가 변경됐습니다. 일시정지 후 다시 시도하세요.");
   IntPtr count;
   if(target!=before&&(!WriteProcessMemory(handle,(IntPtr)address,BitConverter.GetBytes(target),4,out count)||count.ToInt64()!=4))
    throw new InvalidOperationException("수치 변경에 실패했습니다.");
   if(Value(address)!=target)throw new InvalidOperationException("변경 결과가 다릅니다. 게임에서 확인하세요.");
   return field.Display(before)+" → "+field.Display(target)+(target==before?" (변화 없음)":"");
  }
 }
}
