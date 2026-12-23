using System;
using System.Collections.Generic;
namespace HEXSHIFT.Engine {
 // EU4 1.37.5 leader types: 0 general, 1 admiral, 2 conquistador, 3 explorer.
 internal sealed class Eu4Leader {
  internal readonly long Identity;
  internal readonly int Type;
  internal Eu4Leader(long identity,int type) {
   if(identity==0||type<0||type>3)throw new ArgumentException("지휘관 정보가 올바르지 않습니다.");
   Identity=identity;Type=type;
  }
  internal static string Command(string id){
   switch(id){
    case "EU4_general":return "leader 9999 9999 9999 9999";
    case "EU4_admiral":return "admiral 9999 9999 9999 30";
    default:throw new ArgumentException("지원하지 않는 지휘관입니다.");
   }
  }
  internal static Eu4Leader NewLeader(IList<Eu4Leader> before,IList<Eu4Leader> after,int type){
   if(type!=0&&type!=1)throw new ArgumentOutOfRangeException("type");
   var seen=new Dictionary<long,int>();
   foreach(var item in before)seen.Add(item.Identity,item.Type);
   Eu4Leader added=null;
   foreach(var item in after){
    int previous;
    if(seen.TryGetValue(item.Identity,out previous)){
     if(previous!=item.Type)throw new InvalidOperationException("기존 지휘관 유형이 달라졌습니다.");
     seen.Remove(item.Identity);
    }else{
     if(added!=null||item.Type!=type)throw new InvalidOperationException("새 지휘관을 한 명으로 특정할 수 없습니다.");
     added=item;
    }
   }
   if(seen.Count!=0)throw new InvalidOperationException("기존 지휘관 목록이 변경되었습니다.");
   if(added!=null)foreach(var item in before)if(item.Identity==added.Identity)throw new InvalidOperationException("기존 지휘관이 중복되었습니다.");
   return added;
  }
 }
}
