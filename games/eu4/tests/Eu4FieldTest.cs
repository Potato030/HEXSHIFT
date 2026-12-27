using System;
using HEXSHIFT.Engine;
class Eu4FieldTest {
 static void Check(string id,int before,int change,int expected){
  var field=Eu4Data.Resource("EU4_"+id);
  if(field.Target(before,change)!=expected)throw new Exception(id);
 }
 static void Main(){
  using(var game=new PreviewGame("test")){
   try{Eu4Data.RequireLoadedCountry(0);throw new Exception("missing loading state");}
   catch(GameLoadingException e){if(!game.CanWaitForGame(e))throw;}
   Eu4Data.RequireLoadedCountry(1);
   if(!game.CanWaitForGame(new GameLoadingException("localized text")))throw new Exception("loading depended on text");
   if(game.CanWaitForGame(new InvalidOperationException("플레이 국가가 여러 개입니다.")))throw new Exception("unsafe retry");
  }
  Check("cash",110062113,10000,120062113);
  Check("cash",120062113,-10000,110062113);
  Check("manpower",112511,50,162511);
  Check("sailors",1155591,1000,2155591);
  Check("sailors",2155591,-1000,1155591);
  Check("sailors",1155591,-2000,0);
  Check("pp",3000,100,100000);
  Check("pp",3000,-5,0);
  Check("pp",3000,7,10000);
  Check("adm",403,100,503);
  Check("dip",386,50,436);
  Check("mil",386,-50,336);
  Check("prestige",93389,10,100000);
  Check("stability",1000,-6,-3000);
  Check("legitimacy",45000,85,85000);
  Check("corrupt",90,0,0);
  Check("inflation",4500,-5,0);
  Check("exhaust",19000,5,20000);
  try{Eu4Data.Resource("unknown");throw new Exception("unknown accepted");}catch(ArgumentException){}
  Console.WriteLine("All 13 EU4 resource calculations passed");
 }
}
