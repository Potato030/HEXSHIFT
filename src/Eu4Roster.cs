using System;
using System.Collections.Generic;
namespace HEXSHIFT.Engine {
 sealed partial class Eu4Data {
  internal int OfficerNation(long player){
   long game=Ptr(image+0x233fe78);
   if(Read(game+0x24d0,1)[0]!=0)throw new InvalidOperationException("비철인 싱글플레이에서만 모집할 수 있습니다.");
   long manager=Ptr(game+0x1e00);
   if(Ptr(manager)!=image+0x1cb8460||Read(Ptr(manager+0x418)+0x48,1)[0]!=1)
    throw new InvalidOperationException("게임을 일시정지한 후 모집하세요.");
   if(Ptr(game+0x1e60)!=Ptr(player+0x20))throw new InvalidOperationException("국가가 변경되었습니다. 다시 연결하세요.");
   return Value(player+0x24)&0xffff;
  }
  internal bool OfficerMatches(Eu4Leader leader){
   return Value(leader.Identity+0x40)==leader.Type&&
    Value(leader.Identity+0x44)==(leader.Type==1?30:9999)&&
    Value(leader.Identity+0x48)==9999&&Value(leader.Identity+0x4c)==9999&&Value(leader.Identity+0x50)==9999;
  }
  internal List<Eu4Leader> Roster(long player,string tag) {
   Check(player,tag);
   var result=new List<Eu4Leader>();
   var visited=new HashSet<long>();
   for(long node=Ptr(player+0x1468);node!=0;node=Ptr(node+16)){
    if(!visited.Add(node)||visited.Count>512)throw new InvalidOperationException("지휘관 목록을 확인할 수 없습니다.");
    long person=Ptr(node);
    if(Ptr(person)!=image+0x1cbc1b8)throw new InvalidOperationException("지휘관 형식이 다릅니다.");
    result.Add(new Eu4Leader(person,Value(person+0x40)));
   }
   return result;
  }
 }
}
