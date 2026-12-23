using System;
using System.Threading;
using System.Threading.Tasks;
namespace HEXSHIFT.Engine {
 sealed partial class EngineHost {
  CancellationTokenSource officerRequest;
  static bool IsOfficer(string id){return id=="EU4_general"||id=="EU4_admiral";}
  static string OfficerHint(string id){
   return "게임 내부에서 무료 모집 · "+Eu4Leader.Command(id)+" · 일시정지 후 사용하세요.";
  }
  async Task Recruit(Feature f){
   int type=f.id=="EU4_general"?0:1;
   var data=eu4Data;long player=eu4Player;string tag=country;
   int pid=eu4Pid;long started=sessionTicks;
   data.Check(player,tag);
   int nation=data.OfficerNation(player);
   var before=data.Roster(player,tag);
   long dip=player+Eu4Data.Resource("EU4_dip").Offset,mil=player+Eu4Data.Resource("EU4_mil").Offset;
   int oldDip=data.Value(dip),oldMil=data.Value(mil);
   busy=true;
   using(var request=new CancellationTokenSource()){
    officerRequest=request;
    try{
     await Task.Run(()=>native.RecruitEu4(pid,started,nation,tag,type==1,request.Token));
     if(data!=eu4Data||pid!=eu4Pid||started!=sessionTicks)
      throw new InvalidOperationException("연결이 변경되었습니다. 지휘관 명단을 확인하세요.");
     var added=Eu4Leader.NewLeader(before,data.Roster(player,tag),type);
     if(added==null)throw new InvalidOperationException("새 지휘관이 확인되지 않았습니다. 재시도 전 명단을 확인하세요.");
     if(!data.OfficerMatches(added))
      throw new InvalidOperationException("1명이 추가됐지만 능력치가 다릅니다. 추가 모집 전 명단을 확인하세요.");
     if(data.Value(dip)!=oldDip||data.Value(mil)!=oldMil)
      throw new InvalidOperationException("1명이 추가됐지만 군사력 또는 외교력이 달라졌습니다. 점수를 확인하세요.");
     Notice(f.label,"1명 모집 확인 · 능력치 확인 · 비용 0",false);
    }finally{officerRequest=null;busy=false;}
   }
  }
 }
}
