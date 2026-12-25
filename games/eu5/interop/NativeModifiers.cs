using System;using System.Collections.Generic;using System.Text;
namespace HEXSHIFT.Trainer {
 public static class NativeModifiers {
  public static Dictionary<string,decimal> Read(MemorySession m,long country){
   var result=new Dictionary<string,decimal>();long owner=country+0x4d30;if(m.ReadInt64(owner)!=m.ModuleBase+0xc850e58)throw new InvalidOperationException("국가 보정 형식이 다릅니다.");
   long list=m.ReadInt64(owner+8);int count=BitConverter.ToInt32(m.Read(owner+0x14,4),0);if(count<0||count>4096)throw new InvalidOperationException("국가 보정 목록 범위가 다릅니다.");
   for(int n=0;n<count;n++){long entry=list+n*0x48L,definition=m.ReadInt64(entry+0x10);if(m.ReadInt64(entry)!=m.ModuleBase+0xc850ca8||m.ReadInt64(definition)!=m.ModuleBase+0xccb0c88)throw new InvalidOperationException("국가 보정 목록이 변경되었습니다.");byte[] b=m.Read(definition+0x18,16);int length=b[15]&15;if((b[15]&0x80)!=0){length=BitConverter.ToInt32(b,8);if(length<1||length>128)throw new InvalidOperationException("보정 이름 범위가 다릅니다.");b=m.Read(BitConverter.ToInt64(b,0),length);}string key=Encoding.ASCII.GetString(b,0,length);if(!key.StartsWith("yh_native_v1_a"))continue;int id;if(!int.TryParse(key.Substring(14),out id)||id<12||id>20)continue;string feature="A"+id;if(result.ContainsKey(feature))throw new InvalidOperationException("트레이너 보정이 중복되어 있습니다.");result[feature]=m.ReadInt64(entry+0x30)/100000m*(id==16?1:100);}
   if(m.ReadInt64(owner+8)!=list||BitConverter.ToInt32(m.Read(owner+0x14,4),0)!=count)throw new InvalidOperationException("보정 목록이 변경되었습니다. 다시 확인하세요.");return result;
  }
 }
}
