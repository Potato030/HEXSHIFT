using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using HEXSHIFT.Engine;

// Uses only packaged resources and, optionally, a read-only file stream for the locally installed build.
class Eu5ProfileTest {
 const string Current="54277fb590b96577c3e9df92f9b9edd5ba308583518464850008f003e7059b73";
 const string Legacy="db67accac67ad607add20861e416c174f07192645831182f6dd96b2f46fbcb33";
 static int count;
 static void Check(bool ok,string what){if(!ok)throw new Exception(what);count++;}
 static void Reject(Action action,string what){
  try{action();}
  catch(InvalidDataException){count++;return;}
  catch(InvalidOperationException){count++;return;}
  throw new Exception("Expected refusal for "+what);
 }
 static void Main(string[] args){
  string root=args[0];
  var json=new JavaScriptSerializer();
  string file=Path.Combine(root,"eu5-profile.json");
  var db=Eu5Profiles.Load(file);
  var current=db.Select(Current);
  var previous=db.Select(Legacy);
  Check(current.steamBuild=="27086590"&&current.ResourcesOnly&&!previous.ResourcesOnly,"wrong scope");
  Check(current.countryTagOffset==19640&&current.countryCultureOffset==17352,"country data layout");
  Check(previous.countryTagOffset==19616&&previous.countryCultureOffset==17328,"legacy layout");
  Check(current.playerManagerRva!=previous.playerManagerRva&&current.playerVtableRva!=previous.playerVtableRva,"player layout");
  Check(current.countryDatabaseRva!=previous.countryDatabaseRva&&current.cultureDatabaseRva!=previous.cultureDatabaseRva,"database layout");
  Reject(()=>db.Select(new string('0',64)),"unrecognized image");
  Reject(()=>db.Select(Current.Substring(0,63)),"prefix");
  Reject(()=>db.Select(null),"missing image");
  current.CheckTag("KOR");current.CheckTag("A01");
  Reject(()=>current.CheckTag(""),"country not loaded");
  Reject(()=>current.CheckTag("K?R"),"invalid country");
  var entries=json.Deserialize<List<Feature>>(File.ReadAllText(Path.Combine(root,"features.json"))).Where(f=>f.game=="eu5").ToArray();
  Check(entries.Length==57,"catalog size");
  var recovery=entries.Single(f=>f.id=="raise_control");
  Check(recovery.kind=="number"&&recovery.targets!=null&&
    recovery.targets.SequenceEqual(new[]{"자동 1곳","정복지 전체","지도에서 선택"}),"control targets retain their indexes");
  var cap=entries.Single(f=>f.id=="control_cap");
  Check(cap.kind=="modifier"&&cap.targets!=null&&cap.targets.SequenceEqual(new[]{"지도에서 선택","국가 전체"}),
    "control cap defaults to the selected location, country is opt-in");
  Check(entries.Where(f=>f.kind=="modifier"&&f.id!="control_cap").All(f=>f.targets==null||f.targets.Length==0),
    "only the control cap exposes a location selector on a sustained modifier");
  Check(entries.Count(f=>current.Supports(f.id))==13,"available count");
  Check(entries.Count(f=>current.Hold(f.id)!=null)==44,"hold count");
  Check(entries.All(f=>previous.Supports(f.id)&&previous.Hold(f.id)==null),"legacy support");
  foreach(var field in current.fields){
   var f=entries.Single(row=>row.id==field.id);
   Check(f.kind=="number"||f.id=="A5","one-shot only");
   Check(f.mode=="external"&&current.Supports(f.id)&&field.unitScale>0,"profile field");
   Check((f.id.StartsWith("culture_")?"culture":"country")==field.target,"owner");
  }
  foreach(var id in new[]{"B8","A10","A11","A12","A20","B6","court_999","control_cap","raise_control","not-a-field"}){
   Check(!current.Supports(id)&&current.Hold(id).Contains("재검증 대기"),"held "+id);
  }
  var orig=File.ReadAllText(file);
  string temp=Path.GetTempFileName();
  try{
   foreach(var changed in new[]{orig.Replace(Current,Legacy),orig.Replace("\"resources\"","\"legacy\""),
     orig.Replace("\"A2\"","\"A1\""),orig.Replace("\"A2\"","\"A10\""),orig.Replace("\"unitScale\": 1,","\"unitScale\": 0,")}){
    File.WriteAllText(temp,changed);
    Reject(()=>Eu5Profiles.Load(temp),"malformed profile");
   }
  }finally{File.Delete(temp);}
  if(args.Length==2){
   string digest;
   using(var fileStream=File.OpenRead(args[1]))using(var hash=SHA256.Create())
    digest=BitConverter.ToString(hash.ComputeHash(fileStream)).Replace("-","").ToLowerInvariant();
   Check(db.Select(digest)==current,"installed build did not match");
   Console.WriteLine("Installed EU5 identified by file digest: "+current.steamBuild);
  }
  Console.WriteLine("EU5 profile: "+count+" checks passed. No game launch or process access.");
 }
}
