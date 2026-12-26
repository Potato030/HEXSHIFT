using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace HEXSHIFT.Trainer {
 public sealed class SupplyTarget {
  public long Country,Goods,Market,Entry;
  public int CountryId,GoodsId,MarketId;
  public string Key;
 }
 public static class GoodsSupply {
  // The pinned positive add_goods_supply branch updates ALL six counters.
  // Negative amounts use a different consumption path and are not supported here.
  public static readonly int[] Offsets={0x28,0x98,0xc8,0x60,0x68,0x80};
  public static long[] AddedValues(long[] before,decimal amount){
   if(before==null||before.Length!=6)throw new ArgumentException("Supply counters");
   if(amount<=0||amount>10000||amount%100!=0)throw new ArgumentOutOfRangeException("amount","공급량은 100 단위, 100~10000 범위로 설정하세요.");
   long delta=checked((long)(amount*100000));return before.Select(v=>checked(v+delta)).ToArray();
  }
  static int I(MemorySession m,long a){return BitConverter.ToInt32(m.Read(a,4),0);}
  static string Key(MemorySession m,long goods){byte[] b=m.Read(goods+0x18,16);int n=b[15]&15;if((b[15]&0x80)!=0){n=BitConverter.ToInt32(b,8);if(n<1||n>128)throw new InvalidOperationException("재화 이름 길이가 다릅니다.");b=m.Read(BitConverter.ToInt64(b,0),n);}string key=Encoding.ASCII.GetString(b,0,n);if(!System.Text.RegularExpressions.Regex.IsMatch(key,@"\A[a-z0-9_]{1,128}\z"))throw new InvalidOperationException("재화 이름 형식이 다릅니다.");return key;}
  public static SupplyTarget Resolve(MemorySession m,long country){
   long image=m.ModuleBase;Func<long,long> Q=m.ReadInt64;
   if(Q(country)!=image+0xc801b48)throw new InvalidOperationException("플레이 국가 객체가 변경되었습니다.");
   long manager=Q(image+0xfb37028);if(manager==0)throw new InvalidOperationException("재화 상세 패널을 열어주세요.");long view=Q(manager+0x200);if(view==0||Q(view)!=image+0xce14bf8)throw new InvalidOperationException("재화 상세 패널을 열어주세요.");
   long goods=Q(view+0x80);if(goods==0||Q(goods)!=image+0xca5ee58)throw new InvalidOperationException("추가할 재화의 상세 패널을 열어주세요.");
   int capital=BitConverter.ToUInt16(m.Read(country+0x4724,2),0);long locations=Q(image+0xfacd1e8);if(locations==0||capital<=0||capital==65535||capital>=I(m,locations+0x15c))throw new InvalidOperationException("수도 위치를 확인하지 못했습니다.");
   long location=Q(Q(locations+0x150)+capital*8L);if(Q(location)!=image+0xc83f508||I(m,Q(location+0x10))!=-16)throw new InvalidOperationException("수도 위치 형식이 다릅니다.");int marketId=I(m,location+0xd80);long market=m.DatabaseObject(0xfad6c48,marketId,0xc843f48,8);
   long container=market+0xb0;if(Q(container)!=image+0xc97da28)throw new InvalidOperationException("시장 재화 형식이 다릅니다.");int id=I(m,goods+0x10),count=I(m,container+0x14);if(id<0||id>=count||count>4096)throw new InvalidOperationException("시장 재화 항목이 아직 없습니다.");
   long entry=Q(container+8)+id*0x1b8L;if(Q(entry)!=goods)throw new InvalidOperationException("선택한 재화와 시장 항목이 다릅니다.");string key=Key(m,goods);
   if(Q(manager+0x200)!=view||Q(view+0x80)!=goods)throw new InvalidOperationException("선택 재화가 변경되었습니다. 다시 적용하세요.");
   return new SupplyTarget{Country=country,CountryId=I(m,country+16),Goods=goods,GoodsId=id,Market=market,MarketId=marketId,Entry=entry,Key=key};
  }
  public static SupplyTarget Apply(MemorySession m,long country,decimal amount,Func<long> localCountry){
   m.RequireWrite();AddedValues(new long[6],amount);
   if(m.ImageHash()!=MoraleCode.Hash)throw new InvalidOperationException("지원하지 않는 EU5 버전입니다.");
   byte[] expected={0x48,0x01,0x70,0x28,0x48,0x01,0xb0,0x98,0,0,0};
   if(!m.Read(m.ModuleBase+0x1e42410,expected.Length).SequenceEqual(expected))throw new InvalidOperationException("재화 공급 명령이 변경되어 있습니다.");
   Action paused=()=>{long manager=m.ReadInt64(m.ModuleBase+MoraleCode.ManagerRva);if(manager==0||m.Read(manager+0x20,1)[0]!=1)throw new InvalidOperationException("재화 공급 테스트는 게임을 일시정지한 뒤 적용하세요.");};
   paused();System.Threading.Thread.Sleep(150);paused();
   SupplyTarget result=null;
   m.WithStoppedThreads(()=>{
    paused();
    if(localCountry()!=country)throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");
    var target=Resolve(m,country);long[] before=Offsets.Select(o=>m.ReadInt64(target.Entry+o)).ToArray(),after=AddedValues(before,amount);
    m.WriteFixedBatch(target.Entry,Offsets,before,after);result=target;
   });return result;
  }
 }
 public sealed partial class MemorySession {
  internal void WithStoppedThreads(Action action){
   RequireWrite();if(Pid==System.Diagnostics.Process.GetCurrentProcess().Id)throw new InvalidOperationException("Cannot suspend the trainer itself");var stopped=new Dictionary<int,IntPtr>();
   try{bool stable=false;for(int pass=0;pass<4;pass++){process.Refresh();bool added=false;foreach(var thread in process.Threads.Cast<System.Diagnostics.ProcessThread>()){if(stopped.ContainsKey(thread.Id))continue;var h=OpenThread(0x1a,false,(uint)thread.Id);if(h==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());if(SuspendThread(h)==uint.MaxValue){CloseHandle(h);throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());}stopped.Add(thread.Id,h);added=true;}if(!added){stable=true;break;}}if(!stable)throw new InvalidOperationException("게임 스레드가 변경 중입니다. 다시 시도하세요.");action();}
   finally{var failures=new List<Exception>();foreach(var h in stopped.Values){if(ResumeThread(h)==uint.MaxValue)failures.Add(new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error()));CloseHandle(h);}if(failures.Count>0)throw new AggregateException("게임 스레드 재개 확인 실패",failures);}
  }
  // Used only while all target threads are stopped. Roll back even a partial write.
  internal void WriteFixedBatch(long entry,int[] offsets,long[] before,long[] after){
   RequireWrite();if(offsets.Length!=before.Length||before.Length!=after.Length)throw new ArgumentException("Batch length");
   FixedCounterBatch.Apply(before,after,index=>ReadInt64(entry+offsets[index]),(index,value)=>WriteBytes(entry+offsets[index],BitConverter.GetBytes(value)));
  }
 }
 internal static class FixedCounterBatch {
  internal static void Apply(long[] before,long[] after,Func<int,long> read,Action<int,long> write){
   if(before.Length!=after.Length)throw new ArgumentException("Batch length");
   for(int i=0;i<before.Length;i++)if(read(i)!=before[i])throw new InvalidOperationException("재화 값이 변경되었습니다.");
   int touched=-1;try{for(int i=0;i<before.Length;i++){touched=i;write(i,after[i]);if(read(i)!=after[i])throw new InvalidOperationException("재화 공급 확인 실패");}}
   catch(Exception failure){var failures=new List<Exception>{failure};for(int i=touched;i>=0;i--){try{if(read(i)!=before[i])write(i,before[i]);if(read(i)!=before[i])throw new InvalidOperationException("재화 복원 확인 실패");}catch(Exception rollback){failures.Add(rollback);}}
    if(failures.Count>1)throw new AggregateException("일부 재화 값을 복원하지 못했습니다. 추가 적용을 중지하고 게임을 확인하세요.",failures);throw;
   }
  }
 }
}
