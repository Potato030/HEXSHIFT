using System;
namespace HEXSHIFT.Engine {
 sealed partial class EngineHost {
  int eu4Pid;
  long eu4Player;
  Eu4Data eu4Data;
  static string Eu4Hint(Feature f){
   if(IsOfficer(f.id))return OfficerHint(f.id);
   if(f.id=="EU4_pp")return "현재 값에 더합니다 (0~100). 게임이 세력 투사를 다시 계산하면 바뀔 수 있습니다.";
   string unit=f.id=="EU4_manpower"?"1 = 1,000명":
    f.id=="EU4_sailors"?"1 = 1명 · 현재 선원 수에 더할 값":
    Eu4Data.Resource(f.id).Absolute?"최종 수치 설정":"현재 수치에 더할 값";
   return unit+" · 비철인 싱글플레이 전용";
  }
  void CloseEu4(){
   if(officerRequest!=null)officerRequest.Cancel();
   if(eu4Data!=null){eu4Data.Dispose();eu4Data=null;country="";}
   eu4Pid=0;eu4Player=0;
  }
  void ConnectEu4(){
   CloseEu4();
   var data=new Eu4Data(selected,true);
   try{
    string tag;
    long player=data.Player(out tag);
    data.Check(player,tag);
    sessionTicks=selected.StartTime.ToUniversalTime().Ticks;
    eu4Player=player;country=tag;eu4Pid=selected.Id;eu4Data=data;
    RefreshProcess();
    if(eu4Pid==0)throw new InvalidOperationException("EU4를 다시 연결하세요.");
    message=country+" · 국가 수치 직접 연결";
   }catch{if(eu4Data==data)CloseEu4();else data.Dispose();throw;}
  }
  decimal? Eu4Current(Feature f){
   if(eu4Data==null||IsOfficer(f.id))return null;
   var field=Eu4Data.Resource(f.id);
   try{return field.Display(eu4Data.Value(eu4Player+field.Offset));}
   catch(InvalidOperationException){return null;}
  }
  async System.Threading.Tasks.Task ApplyEu4(Feature f,bool hotkey){
   RequireIdle();RefreshProcess();
   if(!Ready(f)||eu4Data==null||selected==null||selected.HasExited||shuttingDown||fixture||(hotkey&&!HotkeysAllowed()))
    throw new InvalidOperationException("EU4 비철인 싱글플레이에 먼저 연결하세요.");
   if(IsOfficer(f.id)){await Recruit(f);return;}
   if(f.value<f.min||f.value>f.max)throw new ArgumentOutOfRangeException("value");
   string result=eu4Data.Change(eu4Player,country,f.id,f.value);
   Notice(f.label,result,false);
  }
 }
}