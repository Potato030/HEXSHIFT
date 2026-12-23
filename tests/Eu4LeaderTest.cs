using System;
using HEXSHIFT.Engine;
class Eu4LeaderTest {
 static void Reject(Action f){
  try{f();}catch(InvalidOperationException){return;}
  throw new Exception("unsafe match");
 }
 static void Main(){
  var g=new Eu4Leader(1,0);var a=new Eu4Leader(2,1);
  var empty=new Eu4Leader[0];
  if(Eu4Leader.NewLeader(empty,new[]{g},0)!=g)throw new Exception("general");
  if(Eu4Leader.NewLeader(new[]{g},new[]{a,g},1)!=a)throw new Exception("admiral");
  if(Eu4Leader.NewLeader(new[]{g,a},new[]{a,g},1)!=null)throw new Exception("reorder");
  Reject(()=>Eu4Leader.NewLeader(empty,new[]{a},0));
  Reject(()=>Eu4Leader.NewLeader(new[]{g},new[]{a},1));
  Reject(()=>Eu4Leader.NewLeader(empty,new[]{g,a},0));
  Reject(()=>Eu4Leader.NewLeader(new[]{a},new[]{a,a},1));
  Reject(()=>Eu4Leader.NewLeader(empty,new[]{new Eu4Leader(3,2)},0));
  if(Eu4Leader.Command("EU4_general")!="leader 9999 9999 9999 9999"||Eu4Leader.Command("EU4_admiral")!="admiral 9999 9999 9999 30")throw new Exception("command");
  try{Eu4Leader.Command("EU4_mil");throw new Exception("unexpected console");}catch(ArgumentException){}
  Console.WriteLine("Leader selection and presets passed");
 }
}
