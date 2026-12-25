using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine {
 public sealed class Field {
  public string id,target;
  public int offset,unitScale;
  public decimal min,max;
 }

 public sealed class Profile {
  public string sha256,steamBuild,support;
  public long countryVtableRva,cultureVtableRva,playerManagerRva,countryDatabaseRva,cultureDatabaseRva,playerVtableRva;
  public int countryTagOffset,countryCultureOffset;
  [ScriptIgnore] public List<Field> fields;
  [ScriptIgnore] public long scale;

  // The legacy native implementation is only valid for the exact original image.
  public bool ResourcesOnly {get{return support!="legacy" || sha256!=HEXSHIFT.Trainer.MoraleCode.Hash;}}
  public bool Supports(string id){return !ResourcesOnly || fields.Any(f=>f.id==id);}
  public object Summary(){
   return new{steamBuild,resourceIds=ResourcesOnly?fields.Select(f=>f.id).ToArray():null};
  }
  public string Hold(string id){
   return Supports(id)?null:"Steam 빌드 "+steamBuild+"에서 재검증 대기 중입니다. 기존 단축키와 저장값은 유지됩니다.";
  }
  public void CheckTag(string tag){
   if(!ResourcesOnly)return;
   if(String.IsNullOrEmpty(tag))throw new InvalidOperationException("플레이할 국가를 불러오세요.");
   if(!Regex.IsMatch(tag,@"\A[A-Za-z0-9_]{2,4}\z"))
    throw new InvalidOperationException("현재 국가 코드를 확인할 수 없습니다. 국가를 불러온 후 다시 시도하세요.");
  }
 }

 public sealed class Eu5Profiles {
  public int schema;
  public long scale;
  public List<Field> fields;
  public List<Profile> profiles;

  static void Check(bool valid){
   if(!valid)throw new InvalidDataException("EU5 빌드별 연결 정보가 잘못되었습니다. 설치 파일을 다시 확인하세요.");
  }
  public static Eu5Profiles Load(string filename){
   var data=new JavaScriptSerializer().Deserialize<Eu5Profiles>(File.ReadAllText(filename));
   Check(data!=null && data.schema==2 && data.scale==100000 && data.fields!=null &&
         data.fields.Count>0 && data.profiles!=null && data.profiles.Count>0);
   var keys=new HashSet<string>(StringComparer.Ordinal);
   var slots=new HashSet<string>(StringComparer.Ordinal);
   foreach(var f in data.fields){
    Check(f!=null && !String.IsNullOrEmpty(f.id) && keys.Add(f.id) && (f.target=="culture"||f.target=="country")
          && f.offset>=0x20 && f.offset<=0xd0 && f.offset%8==0 && slots.Add(f.target+":"+f.offset)
          && (f.unitScale==1||f.unitScale==100||f.unitScale==1000) && f.min<f.max);
   }
   Check(keys.SetEquals(new[]{"A1","A2","A3","A4","A5","A6","A7","A8","A9",
     "new_army_tradition","new_navy_tradition","culture_tradition","culture_influence"}));
   var hashes=new HashSet<string>(StringComparer.Ordinal);
   foreach(var p in data.profiles){
    Check(p!=null && Regex.IsMatch(p.sha256??"",@"\A[a-f0-9]{64}\z") && hashes.Add(p.sha256));
    Check((p.support=="legacy" && p.sha256==HEXSHIFT.Trainer.MoraleCode.Hash) ||
          (p.support=="resources" && Regex.IsMatch(p.steamBuild??"",@"\A[0-9]{1,12}\z")));
    long[] locations={p.playerManagerRva,p.countryDatabaseRva,p.cultureDatabaseRva,
                      p.playerVtableRva,p.countryVtableRva,p.cultureVtableRva};
    Check(locations.All(v=>v>0 && v<0x40000000 && v%8==0) && locations.Distinct().Count()==locations.Length &&
          p.countryTagOffset>0 && p.countryTagOffset<65536 && p.countryCultureOffset>0 && p.countryCultureOffset<65536);
    p.fields=data.fields;
    p.scale=data.scale;
   }
   return data;
  }
  public Profile Select(string hash){
   var profile=profiles.SingleOrDefault(p=>String.Equals(p.sha256,hash,StringComparison.Ordinal));
   if(profile==null)throw new InvalidOperationException("지원하지 않는 EU5 실행 파일입니다. 설치된 게임 버전을 확인하세요.");
   return profile;
  }
 }
}
