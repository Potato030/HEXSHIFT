using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using HEXSHIFT.Trainer;

namespace HEXSHIFT.Engine {
 public class Feature { public string id,label,group,game,mode,status,kind; public decimal step,min,max,value; public int unitScale; }
 public class Binding { public string Key; public int Mod,Vk; }
 public class Settings {
  public bool Eu4OfficerDefaults; public string Eu5="",Eu4="",Elden=""; public bool Sound=true,Toasts=true,Maximized=true,Hotkeys=true,Offline=true;
  public Dictionary<string,decimal> Values=new Dictionary<string,decimal>();
  public Dictionary<string,Dictionary<string,decimal>> SavedModes=new Dictionary<string,Dictionary<string,decimal>>();
  public List<string> MutedHotkeys=new List<string>();
  public Dictionary<string,Binding> Keys=new Dictionary<string,Binding>(); public List<string> Pins=new List<string>();
 }
 public class Address { public long location; public decimal last; }

 static class Program {
  [STAThread] static int Main(string[] args) {
   Console.InputEncoding=new UTF8Encoding(false); Console.OutputEncoding=new UTF8Encoding(false);
   string root=AppDomain.CurrentDomain.BaseDirectory,data=Path.GetFullPath(Path.Combine(root,"..","data")); bool fixture=false;
   for(int i=0;i<args.Length;i++){if(args[i]=="--root"&&i+1<args.Length)root=Path.GetFullPath(args[++i]);else if(args[i]=="--data"&&i+1<args.Length)data=Path.GetFullPath(args[++i]);else if(args[i]=="--no-process-access")fixture=true;else return 2;}
   AppDomain.CurrentDomain.AssemblyResolve+=(s,e)=>{string file=Path.Combine(root,"runtime",new System.Reflection.AssemblyName(e.Name).Name+".dll");return File.Exists(file)?System.Reflection.Assembly.LoadFrom(file):null;};
   try {return Run(root,data,fixture);}catch(Exception e){Console.Error.WriteLine(e);return 1;}
  }
  [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
  static int Run(string root,string data,bool fixture){bool created;using(var mutex=new Mutex(true,fixture?"Local\\HEXSHIFT.EngineFixture."+Process.GetCurrentProcess().Id:"Local\\YhCheat.Desktop",out created)){if(!created){Console.Error.WriteLine("HEXSHIFT 또는 다른 테스트/백업 앱이 실행 중입니다. 기존 앱을 닫고 HEXSHIFT를 다시 실행하세요.");return 3;}using(var host=new EngineHost(root,data,fixture)){host.Start();Application.Run(host);return 0;}}}
 }

 sealed class HotkeyWindow:NativeWindow,IDisposable {
  readonly Action<int> action; readonly Action<IntPtr> padInput;
  public HotkeyWindow(Action<int> action,Action<IntPtr> input){this.action=action;padInput=input;CreateHandle(new CreateParams{Caption="HEXSHIFT.Engine.Message",Parent=new IntPtr(-3)});}
  protected override void WndProc(ref Message m){if(m.Msg==0xff)padInput(m.LParam);if(m.Msg==0x312)action(m.WParam.ToInt32());base.WndProc(ref m);}
  public void Dispose(){DestroyHandle();}
 }

 sealed partial class EngineHost:ApplicationContext {
  readonly string root,data; readonly bool fixture; readonly JavaScriptSerializer json=new JavaScriptSerializer(); readonly object outputLock=new object();
  readonly Control dispatcher=new Control(); readonly HotkeyWindow keysWindow; readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=750};
  readonly System.Windows.Forms.Timer holdTimer=new System.Windows.Forms.Timer{Interval=25};
  readonly HeldHotkey heldKey=new HeldHotkey(); readonly Stopwatch keyClock=Stopwatch.StartNew();
  readonly Eu5Profiles profiles;
  Settings settings; List<Feature> features; Profile profile; string game="eu5",country="",message="",status="게임을 실행한 뒤 연결하세요.";
  MemorySession session; Process selected; long countryRoot,cultureRoot,sessionTicks; int cultureId; bool busy,scanning,shuttingDown,disposed,draining,outputClosed;
  CancellationTokenSource connectCancellation,foodCancellation=new CancellationTokenSource();
  readonly NativeActionClient native=new NativeActionClient(); MoraleHook morale;
  readonly Dictionary<string,Address> addresses=new Dictionary<string,Address>(); readonly Dictionary<int,Binding> registered=new Dictionary<int,Binding>();
  Dictionary<string,decimal> modifiers=new Dictionary<string,decimal>(); bool foodEnabled; decimal foodAmount; int foodDay=int.MinValue,foodGeneration;
  string supplyPreview="재화 상세 패널을 열면 공급 대상이 표시됩니다.";
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr handle,int id,uint mods,uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr handle,int id);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle,out uint pid);

  public EngineHost(string root,string data,bool fixture){this.root=root;this.data=data;this.fixture=fixture;Directory.CreateDirectory(data);
   try{settings=json.Deserialize<Settings>(File.ReadAllText(Path.Combine(data,"settings.json")));}catch{settings=new Settings();}
   if(settings==null)settings=new Settings();if(settings.Values==null)settings.Values=new Dictionary<string,decimal>();if(settings.Keys==null)settings.Keys=new Dictionary<string,Binding>();if(settings.Pins==null)settings.Pins=new List<string>();
   if(settings.SavedModes==null)settings.SavedModes=new Dictionary<string,Dictionary<string,decimal>>();
   if(settings.MutedHotkeys==null)settings.MutedHotkeys=new List<string>();
   if(!settings.Eu4OfficerDefaults){
    foreach(var key in new[]{"EU4_general","EU4_admiral"}){
     int vk=key=="EU4_general"?118:119;
     if(!settings.Keys.ContainsKey(key)&&!settings.Keys.Any(x=>x.Key.StartsWith("EU4_")&&x.Value.Vk==vk&&x.Value.Mod==0))
      settings.Keys[key]=new Binding{Key=key,Vk=vk};
    }
    settings.Eu4OfficerDefaults=true;
   }
   if(!File.Exists(Path.Combine(data,"settings.json"))&&!settings.Keys.ContainsKey("A1"))settings.Keys["A1"]=new Binding{Key="A1",Vk=104};
   features=json.Deserialize<List<Feature>>(File.ReadAllText(Path.Combine(root,"resources","features.json")));
   foreach(var mode in settings.SavedModes.ToArray()){
    if(mode.Value==null||!features.Any(f=>f.game==mode.Key&&Persistent(f))){settings.SavedModes.Remove(mode.Key);continue;}
    foreach(var saved in mode.Value.ToArray()){
     if(!features.Any(f=>f.game==mode.Key&&f.id==saved.Key&&Persistent(f)&&saved.Value>=f.min&&saved.Value<=f.max))
      mode.Value.Remove(saved.Key);
    }
   }
   profiles=Eu5Profiles.Load(Path.Combine(root,"resources","eu5-profile.json"));
   foreach(var f in features){decimal value;if(settings.Values.TryGetValue(f.game+":"+f.id,out value)&&value>=f.min&&value<=f.max)f.value=value;}
   dispatcher.CreateControl();keysWindow=new HotkeyWindow(OnHotkey,PadInput);timer.Tick+=async(s,e)=>{try{RefreshProcess();if(!busy&&!scanning&&!draining)await RefreshAdvanced();EmitState();}catch(Exception ex){Notice("상태 확인 실패",ex.Message,true);}};
  }
  public void Start(){if(!fixture){Discover();holdTimer.Tick+=OnHoldTick;holdTimer.Start();}RefreshProcess();timer.Start();EmitState();Task.Run(()=>ReadInput());}
  void ReadInput(){try{string line;while((line=Console.ReadLine())!=null){if(line.Length>65536){Write(new{id=(object)null,ok=false,error="요청이 너무 큽니다."});continue;}Dictionary<string,object> request;try{request=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(line);if(request==null)throw new ArgumentException("빈 요청입니다.");}catch{Write(new{id=(object)null,ok=false,error="잘못된 JSON 요청입니다."});continue;}dispatcher.BeginInvoke(new Action(async()=>await Dispatch(request)));}}catch(Exception e){Console.Error.WriteLine(e.Message);}finally{try{dispatcher.BeginInvoke(new Action(async()=>await Shutdown()));}catch{}}}
  void Write(object value){lock(outputLock){if(outputClosed)return;try{Console.WriteLine(new JavaScriptSerializer().Serialize(value));Console.Out.Flush();}catch(IOException){outputClosed=true;try{dispatcher.BeginInvoke(new Action(async()=>await Shutdown()));}catch{}}}}
  void EmitState(){if(!shuttingDown)Write(new{@event="state",data=Snapshot()});}
  void Notice(string heading,string text,bool error){message=heading+" · "+text;Write(new{@event="notice",data=new{heading,message=text,error}});}
  void Log(string text){try{File.AppendAllText(Path.Combine(data,"errors.log"),DateTime.Now.ToString("s")+" "+text+Environment.NewLine);}catch{}}
  static string Str(Dictionary<string,object> p,string key,string fallback=""){object v;return p.TryGetValue(key,out v)?Convert.ToString(v,CultureInfo.InvariantCulture):fallback;}
  static bool Bool(Dictionary<string,object> p,string key,bool fallback=false){object v;return p.TryGetValue(key,out v)?Convert.ToBoolean(v,CultureInfo.InvariantCulture):fallback;}
  static decimal Num(Dictionary<string,object> p,string key){object v;if(!p.TryGetValue(key,out v))throw new ArgumentException("필수 값 누락: "+key);return Convert.ToDecimal(v,CultureInfo.InvariantCulture);}
  void RequireIdle(){if(busy||scanning||draining)throw new InvalidOperationException("다른 작업을 처리 중입니다.");}
  Feature Find(Dictionary<string,object> p){string id=Str(p,"id");var f=features.FirstOrDefault(x=>x.game==game&&x.id==id);if(f==null)throw new ArgumentException("알 수 없는 기능입니다.");return f;}
  async Task Dispatch(Dictionary<string,object> request){object id;request.TryGetValue("id",out id);try{
   if(shuttingDown)throw new InvalidOperationException("종료 중입니다.");string method=Str(request,"method");object raw;var p=request.TryGetValue("params",out raw)?raw as Dictionary<string,object>:null;p=p??new Dictionary<string,object>();object result=null;
   switch(method){
    case "snapshot": result=Snapshot();break;
    case "selectGame":RequireIdle();string next=Str(p,"game");if(next!="eu5"&&next!="eu4"&&next!="elden")throw new ArgumentException("지원하지 않는 게임입니다.");Detach();game=next;message="";settings.Offline=game!="eu4";RefreshProcess();break;
    case "connect":if(scanning){connectCancellation.Cancel();break;}RequireIdle();settings.Offline=Bool(p,"offline",settings.Offline);await Connect();break;
    case "connectWhenReady":{
     RequireIdle();
     int expected=(int)Num(p,"processId");
     if(fixture||!settings.Offline||Str(p,"game")!=game||game=="elden"||expected<=0||selected==null||expected!=selected.Id)
      throw new InvalidOperationException("선택한 싱글플레이 게임을 확인하세요.");
     try{await Connect(expected);}
     catch(InvalidOperationException wait){
      if(!LoadingGame(wait.Message))throw;
      result=new{waiting=true};
     }
     break;
    }
    case "disconnect":await CancelAndDetach();break;
    case "setGamePath":RequireIdle();string target=Str(p,"game"),path=Path.GetFullPath(Str(p,"path"));if(target!="eu5"&&target!="eu4"&&target!="elden")throw new ArgumentException("지원하지 않는 게임입니다.");if(!File.Exists(path)||!String.Equals(Path.GetFileName(path),target=="eu5"?"eu5.exe":target=="eu4"?"eu4.exe":"eldenring.exe",StringComparison.OrdinalIgnoreCase))throw new ArgumentException("올바른 게임 실행 파일을 선택하세요.");if(target==game)Detach();if(target=="eu5")settings.Eu5=path;else if(target=="eu4")settings.Eu4=path;else settings.Elden=path;Save();RefreshProcess();break;
    case "setValue":var f=Find(p);decimal value=Num(p,"value");if((game=="eu4"&&value!=decimal.Truncate(value))||value<f.min||value>f.max)throw new ArgumentOutOfRangeException("value","입력 범위를 벗어났습니다.");f.value=value;settings.Values[f.game+":"+f.id]=value;Save();break;
    case "apply":await Apply(Find(p),true);break;
    case "setEnabled":var enabledFeature=Find(p);if(enabledFeature.kind!="modifier"&&enabledFeature.id!="A10")throw new ArgumentException("켜짐/꺼짐 기능이 아닙니다.");await Apply(enabledFeature,Bool(p,"enabled"));break;
    case "setHotkey":SetHotkey(Find(p),p);break;
    case "setModeSave":
     RequireIdle();
     if(Str(p,"game")!=game||!p.ContainsKey("enabled")||!(p["enabled"] is bool)||!features.Any(item=>item.game==game&&Persistent(item)&&ValidationHold(item.id)==null))
      throw new ArgumentException("지속 기능을 지원하는 게임에서만 저장할 수 있습니다.");
     if(!Bool(p,"enabled"))settings.SavedModes.Remove(game);
     else if(!settings.SavedModes.ContainsKey(game)){
      settings.SavedModes[game]=new Dictionary<string,decimal>();
      foreach(var effect in features.Where(item=>item.game==game&&Persistent(item)&&Enabled(item)))RememberEffect(effect);
     }
     Save();break;
    case "restoreSavedMode":await RestoreSavedMode(Find(p),p);break;
    case "setGameHotkeys":
     if(Str(p,"game")!=game||!p.ContainsKey("enabled")||!(p["enabled"] is bool))throw new ArgumentException("현재 게임의 단축키 설정을 확인하세요.");
     settings.MutedHotkeys.RemoveAll(x=>x==game);
     if(!Bool(p,"enabled"))settings.MutedHotkeys.Add(game);
     UnregisterKeys();Save();break;
    case "resetGameSettings":ResetGameSettings(p);break;
    case "setPreferences":if(p.ContainsKey("offline")&&!Bool(p,"offline"))await CancelAndDetach();settings.Sound=Bool(p,"sound",settings.Sound);settings.Toasts=Bool(p,"toasts",settings.Toasts);settings.Hotkeys=Bool(p,"hotkeys",settings.Hotkeys);settings.Offline=Bool(p,"offline",settings.Offline);UnregisterKeys();Save();break;
    case "setPinned":var pin=Find(p);string key=pin.game+":"+pin.id;settings.Pins.Remove(key);if(Bool(p,"pinned"))settings.Pins.Add(key);Save();break;
    case "diagnostics":RequireIdle();if(profile!=null&&profile.ResourcesOnly)throw new InvalidOperationException("현재 EU5 빌드는 고급 진단을 지원하지 않습니다.");if(session==null)throw new InvalidOperationException("EU5에 먼저 연결하세요.");busy=true;try{long local=CheckedCountry();var current=session;var report=await Task.Run(()=>new ExternalDiagnostics(current).Read(local,profile.countryVtableRva));CheckedCountry();string reportPath=Path.Combine(data,"external-diagnostics.json");File.WriteAllText(reportPath,json.Serialize(report));result=new{path=reportPath};}finally{busy=false;}break;
    case "shutdown":await Shutdown();Write(new{id,ok=true,result=(object)null});return;
    default:throw new ArgumentException("지원하지 않는 요청: "+method);
   }
   if(result==null)result=Snapshot();Write(new{id,ok=true,result});EmitState();
  }catch(Exception e){if(Str(request,"method")!="connectWhenReady")Notice("적용 안 됨",e.Message,true);Write(new{id,ok=false,error=e.Message});EmitState();}}
  string GamePath(){return game=="eu5"?settings.Eu5:game=="eu4"?settings.Eu4:settings.Elden;}
  static bool Advanced(string id){int n;return id=="B6"||id=="B8"||id=="court_999"||(id.StartsWith("A")&&int.TryParse(id.Substring(1),out n)&&n>=11&&n<=20);}
  // Runtime safety checks remain enabled for every build.
  string ValidationHold(string id){return profile==null?null:profile.Hold(id);}
  bool Ready(Feature f){if(f.game=="eu4")return game=="eu4"&&eu4Pid!=0&&!draining&&settings.Offline;return profile!=null&&ValidationHold(f.id)==null&&f.game==game&&f.game=="eu5"&&f.mode=="external"&&session!=null&&!scanning&&!draining&&addresses.Count>0&&(addresses.ContainsKey(f.id)||f.id=="A10"||Advanced(f.id));}
  bool Enabled(Feature f){return f.game==game&&(f.id=="A10"?morale!=null&&morale.Enabled:f.id=="A11"?foodEnabled:modifiers.ContainsKey(f.id));}
  string KeyLabel(Binding b){return ((b.Mod&4)!=0?"Shift + ":"")+((b.Mod&2)!=0?"Ctrl + ":"")+((b.Mod&1)!=0?"Alt + ":"")+(b.Vk>=96&&b.Vk<=105?"Num "+(b.Vk-96):((Keys)b.Vk).ToString());}
  object Snapshot(){return new{game,eu5Profile=profile==null?null:profile.Summary(),connected=(session!=null||eu4Pid!=0)&&!scanning&&!draining,busy=busy||draining,scanning,processRunning=selected!=null,processId=selected==null?0:selected.Id,country,status,message,offline=settings.Offline,
   settings=new{savedModes=settings.SavedModes.ContainsKey(game)?settings.SavedModes[game]:null,sound=settings.Sound,toasts=settings.Toasts,hotkeys=settings.Hotkeys,gameHotkeys=!settings.MutedHotkeys.Contains(game),eu5Path=settings.Eu5,eu4Path=settings.Eu4,eldenPath=settings.Elden,pins=settings.Pins},
   features=features.Select(f=>{Address a;Binding b;decimal applied;return new{id=f.id,label=f.label,group=f.group,game=f.game,kind=f.kind,mode=f.mode,status=f.game=="eu5"&&ValidationHold(f.id)!=null?"experimental-validation-hold":f.status,step=f.step,min=f.min,max=f.max,value=f.value,unitScale=f.unitScale,enabled=Enabled(f),ready=Ready(f),current=f.game=="eu4"?Eu4Current(f):f.game==game&&addresses.TryGetValue(f.id,out a)?(decimal?)(a.last*f.unitScale):f.game==game&&modifiers.TryGetValue(f.id,out applied)?(decimal?)applied:null,hotkey=f.game!="elden"&&settings.Keys.TryGetValue(f.id,out b)?new{vk=b.Vk,mod=b.Mod,label=KeyLabel(b)}:null,pinned=settings.Pins.Contains(f.game+":"+f.id),hint=Hint(f)};}).ToArray()};}
  string Hint(Feature f){if(f.game=="eu4")return Eu4Hint(f);if(f.game=="eu5"&&ValidationHold(f.id)!=null)return ValidationHold(f.id);if(f.game=="elden")return "기능 목록만 통합되어 있습니다. 실제 적용은 준비 중입니다.";if(f.mode=="internal")return "기존 게임 내부 치트에서 사용하는 기능입니다.";if(f.id=="B8")return supplyPreview+" · 수도 공유 시장을 이용하는 다른 국가에도 영향을 줍니다. 일시정지 후 적용하세요.";if(f.id=="A11")return "매 게임 날짜 변경 시 영지·육군 식량 반복 보급. 반복 실행과 꺼짐 후 중단 확인. 부족한 식량의 실제 충전량은 미검증. 꺼짐·연결 해제·앱 종료 시 대기 요청 취소.";if(f.kind=="modifier")return "수치 조절 후 적용/켜짐, 꺼짐은 전용 보정 제거. 일시정지 후 조작. 적용·해제·날짜 진행 확인. 식량 생산 % +70 게임 표시 사용자 확인. 저장 후 게임 재시작 시 정의가 유실됩니다. 별도 테스트 저장에서 사용하세요.";if(f.id=="A10")return "플레이어 육군의 자연 회복 처리 시 최대 사기 충전. 일시정지 또는 회복을 건너뛰는 상황에서는 대기합니다.";if(Advanced(f.id))return "일시정지 후 적용하세요. 게임 자체 생성·배치 절차를 호출합니다. 재검증 대기.";return "추가/감소할 양을 조절하고 적용하세요."+(f.id.StartsWith("culture_")?" 같은 문화를 사용하는 국가에도 반영됩니다.":"");}
  void Save(){string file=Path.Combine(data,"settings.json"),temp=file+".tmp";File.WriteAllText(temp,json.Serialize(settings),new UTF8Encoding(false));if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);}
  void Discover(){var roots=new HashSet<string>(StringComparer.OrdinalIgnoreCase){Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),"Steam")};try{using(var key=Registry.CurrentUser.OpenSubKey("Software\\Valve\\Steam")){if(key!=null&&key.GetValue("SteamPath") is string)roots.Add((string)key.GetValue("SteamPath"));}}catch{}
   foreach(var path in roots.ToArray()){string vdf=Path.Combine(path,"steamapps","libraryfolders.vdf");if(File.Exists(vdf))foreach(System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(File.ReadAllText(vdf),"\"path\"\\s+\"([^\"]+)\""))roots.Add(m.Groups[1].Value.Replace("\\\\","\\"));}
   foreach(string path in roots){string exe=Path.Combine(path,"steamapps","common","Europa Universalis V","binaries","eu5.exe");if(!File.Exists(settings.Eu5)&&File.Exists(exe))settings.Eu5=exe;exe=Path.Combine(path,"steamapps","common","Europa Universalis IV","eu4.exe");if(!File.Exists(settings.Eu4)&&File.Exists(exe))settings.Eu4=exe;exe=Path.Combine(path,"steamapps","common","ELDEN RING","Game","eldenring.exe");if(!File.Exists(settings.Elden)&&File.Exists(exe))settings.Elden=exe;}Save();}
  void RefreshProcess(){if(fixture){status="테스트 모드 · 게임 프로세스 접근 안 함";return;}try{
   string path=GamePath();var matches=new List<Process>();foreach(var p in Process.GetProcessesByName(game=="eu5"?"eu5":game=="eu4"?"eu4":"eldenring")){try{if(String.Equals(p.MainModule.FileName,path,StringComparison.OrdinalIgnoreCase))matches.Add(p);else p.Dispose();}catch{p.Dispose();}}
   if(matches.Count!=1){CloseEu4();foreach(var p in matches)p.Dispose();if(session!=null&&!busy&&!scanning)Detach();if(selected!=null)selected.Dispose();selected=null;status=matches.Count>1?"여러 게임 프로세스 감지 · 하나만 실행하세요":File.Exists(path)?"설치 확인 · 게임 꺼짐":"설치되지 않음 / 경로 미등록";UnregisterKeys();return;}
   Process found=matches[0];long stamp=found.StartTime.ToUniversalTime().Ticks;if(session!=null&&(session.Pid!=found.Id||sessionTicks!=stamp)&&!busy&&!scanning)Detach();if(selected!=null)selected.Dispose();selected=found;
   if(game=="eu4"){
    if(eu4Pid!=found.Id||sessionTicks!=stamp)CloseEu4();
    if(eu4Data!=null)try{eu4Data.Check(eu4Player,country);}catch(Exception error){CloseEu4();message=error.Message;}
    status=eu4Pid==0?"EU4 실행 중 · 연결 대기":"국가 수치 직접 연결";
    RegisterKeys();return;
   }
   if(session!=null&&!busy&&!scanning){try{CheckedCountry();}catch(Exception e){Detach();message=e.Message;}}
   status=scanning?"국가 데이터 확인 중…":session==null?"게임 실행됨 · 트레이너 연결 전":"직접 연결 · "+country;
   if(morale!=null&&morale.Enabled)morale.Pulse();RegisterKeys();
  }catch(Exception e){if(!busy&&!scanning)Detach();status="프로세스 확인 실패";message=e.Message;}}
  static bool LoadingGame(string reason){
   // Only existing loading conditions may be retried. A version or access error ends this Play request.
   switch(reason){
    case "EU4 국가 정보를 읽지 못했습니다. 저장 게임을 불러온 뒤 다시 연결하세요.":
    case "EU4 국가 목록을 확인할 수 없습니다.":
    case "플레이 국가를 찾지 못했습니다.":
    case "플레이할 국가를 불러오세요.":
    case "플레이 국가가 아직 정해지지 않았습니다.":
    case "게임 데이터베이스가 준비되지 않았습니다.":
    case "플레이어가 한 명인 싱글플레이 게임에서만 연결합니다.":
    case "현재 로컬 플레이어를 확실하게 식별하지 못했습니다.":
    case "게임 값을 읽을 수 없습니다. 연결을 다시 확인하세요.":return true;
    default:return false;
   }
  }
  async Task Connect(int expectedProcess=0){if(fixture)throw new InvalidOperationException("테스트 모드에서는 게임에 연결하지 않습니다.");RefreshProcess();if(game=="elden")throw new InvalidOperationException("엘든 링은 목록만 통합했습니다. 트레이너는 아직 준비 전입니다.");if(!settings.Offline)throw new InvalidOperationException("오프라인 싱글플레이 여부를 확인하세요.");if(selected==null)throw new InvalidOperationException("연결할 게임을 먼저 실행하세요.");if(expectedProcess!=0&&selected.Id!=expectedProcess)throw new InvalidOperationException("게임이 변경되었습니다. 다시 연결하세요.");if(game=="eu4"){ConnectEu4();return;}if(session!=null)return;
   scanning=true;connectCancellation=new CancellationTokenSource();EmitState();try{session=new MemorySession(selected.Id,settings.Eu5);sessionTicks=session.Started.Ticks;var current=session;var token=connectCancellation.Token;
    var matched=await Task.Run(()=>profiles.Select(current.ImageHash()));
    token.ThrowIfCancellationRequested();
    countryRoot=await Task.Run(()=>current.LocalCountry(matched.playerManagerRva,matched.countryDatabaseRva,matched.playerVtableRva,matched.countryVtableRva));
    token.ThrowIfCancellationRequested();
    profile=matched;
    country=Encoding.ASCII.GetString(current.Read(countryRoot+profile.countryTagOffset,4)).TrimEnd('\0');
    profile.CheckTag(country);
    cultureId=BitConverter.ToInt32(current.Read(countryRoot+profile.countryCultureOffset,4),0);cultureRoot=current.DatabaseObject(profile.cultureDatabaseRva,cultureId,profile.cultureVtableRva,8);CheckedCountry();
    foreach(var field in profile.fields){long address=(field.target=="culture"?cultureRoot:countryRoot)+field.offset;addresses[field.id]=new Address{location=address,last=(decimal)current.ReadInt64(address)/profile.scale};features.First(f=>f.game=="eu5"&&f.id==field.id).unitScale=field.unitScale;}
    Notice("EU5 직접 연결 · "+country,"국가·문화 수치 및 즉시 실행 "+addresses.Count+"개 준비 완료"+(profile.ResourcesOnly?" · 빌드 "+profile.steamBuild:""),false);
   }catch{scanning=false;Detach();throw;}finally{scanning=false;connectCancellation.Dispose();connectCancellation=null;RefreshProcess();}}
  long CheckedCountry(){if(session==null)throw new InvalidOperationException("게임에 먼저 연결하세요.");long local=session.LocalCountry(profile.playerManagerRva,profile.countryDatabaseRva,profile.playerVtableRva,profile.countryVtableRva);if(local!=countryRoot||!session.IsCountry(local,profile.countryVtableRva,profile.countryTagOffset,country))throw new InvalidOperationException("플레이 국가가 변경되었습니다. 다시 연결하세요.");return local;}
  static bool Persistent(Feature f){
   // A temporary build restriction must not discard saved settings.
   return f.mode=="external"&&(f.kind=="modifier"||f.kind=="toggle");
  }
  void RememberEffect(Feature f){
   var saved=settings.SavedModes[f.game];
   if(!Enabled(f)){saved.Remove(f.id);return;}
   decimal applied;
   saved[f.id]=f.id=="A11"?foodAmount:modifiers.TryGetValue(f.id,out applied)?applied:f.value;
  }
  async Task RestoreSavedMode(Feature f,Dictionary<string,object> p){
   RequireIdle();
   Dictionary<string,decimal> saved;decimal value;
   if(Str(p,"game")!=game||!Persistent(f)||!settings.Offline||!Ready(f)||Enabled(f)||
      !settings.SavedModes.TryGetValue(game,out saved)||!saved.TryGetValue(f.id,out value)||
      value<f.min||value>f.max||Str(p,"country")!=country||selected==null||Num(p,"processId")!=selected.Id)
    throw new InvalidOperationException("현재 연결과 저장된 지속 기능을 확인하세요.");
   decimal previous=f.value;
   f.value=value;
   try{await Apply(f,true);}catch{f.value=previous;throw;}
   settings.Values[f.game+":"+f.id]=value;Save();
  }
  async Task Apply(Feature f,bool? enabled){
   var original=session;
   await ApplyCore(f,enabled);
   if(original!=null&&original==session&&game==f.game&&Persistent(f)&&settings.SavedModes.ContainsKey(game)){
    RememberEffect(f);
    try{Save();}catch(Exception){Notice("모드 저장 실패","게임에는 반영했지만 로컬 설정을 저장하지 못했습니다.",true);}
   }
  }
  async Task ApplyCore(Feature f,bool? enabled){if(f.game=="eu4"){await ApplyEu4(f,enabled==null);return;}if(f.game!=game||f.game!="eu5")throw new InvalidOperationException("이 게임은 연결 준비 중입니다.");
   string hold=ValidationHold(f.id);
   if(hold!=null)throw new InvalidOperationException(hold);
   if(f.id=="A11"&&enabled==false){foodGeneration++;foodEnabled=false;foodCancellation.Cancel();native.CancelPending(5);Notice(f.label,"꺼짐 · 대기 요청 취소 / 이후 반복 보급 중지",false);return;}RequireIdle();if(!settings.Offline||!Ready(f))throw new InvalidOperationException("EU5 싱글플레이 저장 게임에 먼저 연결하세요.");
   if(f.id=="A10"){bool on=enabled??!Enabled(f);busy=true;try{CheckedCountry();if(on&&morale==null)morale=new MoraleHook(session,BitConverter.ToInt32(session.Read(countryRoot+16,4),0));if(morale!=null)morale.SetEnabled(on);Notice(f.label,on?"켜짐 · 다음 회복 처리부터 적용":"꺼짐",false);}finally{busy=false;}return;}
   if(Advanced(f.id)){await ExecuteAdvanced(f,enabled??(f.kind=="modifier"?!Enabled(f):true),false);return;}
   busy=true;try{CheckedCountry();Address address=addresses[f.id];Field field=profile.fields.First(x=>x.id==f.id);if(field.target=="culture"&&(BitConverter.ToInt32(session.Read(countryRoot+profile.countryCultureOffset,4),0)!=cultureId||session.ReadInt64(cultureRoot)!=session.ModuleBase+profile.cultureVtableRva||BitConverter.ToInt32(session.Read(cultureRoot+8,4),0)!=cultureId))throw new InvalidOperationException("주류 문화가 바뀌었습니다. 다시 연결하세요.");long raw=f.kind=="action"?session.SetFixed(address.location,profile.scale,0,field.min,field.max):session.AddFixed(address.location,profile.scale,f.value/f.unitScale,field.min,field.max);address.last=(decimal)raw/profile.scale;Notice(f.label+" · "+country,"적용 확인 · "+(address.last*f.unitScale).ToString("0.#####"),false);}catch{addresses.Remove(f.id);throw;}finally{busy=false;}}
  async Task ExecuteAdvanced(Feature f,bool enabled,bool repeating){
   if(profile==null||profile.ResourcesOnly)throw new InvalidOperationException("현재 빌드에서는 이 기능을 실행할 수 없습니다.");
   if(f.id=="A11"&&!enabled){foodGeneration++;foodEnabled=false;foodCancellation.Cancel();native.CancelPending(5);return;}if(f.id=="A11"&&!repeating){foodCancellation.Dispose();foodCancellation=new CancellationTokenSource();}CancellationToken cancellation=f.id=="A11"?foodCancellation.Token:CancellationToken.None;busy=true;EmitState();var current=session;int generation=foodGeneration;decimal value=repeating?foodAmount:f.value;
   try{long local=CheckedCountry();int id=BitConverter.ToInt32(current.Read(local+16,4),0);if(f.id=="B8"){var supplied=await Task.Run(()=>GoodsSupply.Apply(current,local,value,()=>current.LocalCountry(profile.playerManagerRva,profile.countryDatabaseRva,profile.playerVtableRva,profile.countryVtableRva)));Notice(f.label,"수도 시장 #"+supplied.MarketId+" · "+supplied.Key+" +"+value+" · 공유 시장 전체에 반영",false);return;}
    int number=0,operation=f.id=="court_999"?1:f.id=="B6"?2:f.id=="A11"?5:enabled?3:4;if(operation==3||operation==4)number=int.Parse(f.id.Substring(1));long raw=checked((long)(value*(number==16?100000m:1000m)));
    string reply=await Task.Run(()=>native.Execute(current,Path.Combine(root,"runtime","HEXSHIFT.Native.dll"),operation,id,number,raw,cancellation));try{File.AppendAllText(Path.Combine(data,"native-actions.log"),DateTime.Now.ToString("s")+" "+f.id+" "+enabled+" "+value+" "+reply+Environment.NewLine);}catch(IOException){}catch(UnauthorizedAccessException){}CheckedCountry();
    if(operation==3||operation==4){modifiers=NativeModifiers.Read(current,local);decimal applied;bool present=modifiers.TryGetValue(f.id,out applied),want=enabled&&value!=0;if(want?(!present||applied!=value):present)throw new InvalidOperationException("요청은 처리됐지만 보정 적용 값을 확인하지 못했습니다. 반복 클릭하지 말고 게임 상태를 확인하세요.");Notice(f.label,want?"켜짐 · 적용값 "+applied:"꺼짐 · 전용 보정 제거 확인",false);}
    else if(f.id=="A11"){if(generation!=foodGeneration)return;foodEnabled=true;foodAmount=value;long state=current.ReadInt64(current.ModuleBase+0xfacd1e8);foodDay=BitConverter.ToInt32(current.Read(state+8,4),0)/24;if(!repeating)Notice(f.label,"켜짐 · 매 게임 날짜 변경 시 "+value+"% 보급",false);}
    else Notice(f.label,"게임 요청 처리 완료 · 게임에서 결과를 확인하세요",false);
   }catch{if(f.id=="A11")foodEnabled=false;throw;}finally{busy=false;}}
  async Task RefreshAdvanced(){if(session==null||profile==null||profile.ResourcesOnly||game!="eu5"||addresses.Count==0)return;try{var target=GoodsSupply.Resolve(session,countryRoot);supplyPreview="현재 대상: "+target.Key+" · 수도 시장 #"+target.MarketId+" (공유 시장)";}catch(Exception e){supplyPreview=e.Message;}
   try{modifiers=NativeModifiers.Read(session,countryRoot);if(foodEnabled){long state=session.ReadInt64(session.ModuleBase+0xfacd1e8);int day=BitConverter.ToInt32(session.Read(state+8,4),0)/24;if(day!=foodDay){foodDay=day;await ExecuteAdvanced(features.First(f=>f.game=="eu5"&&f.id=="A11"),true,true);}}}catch(OperationCanceledException){}catch(Exception e){foodEnabled=false;foodCancellation.Cancel();native.CancelPending(5);Notice("고급 기능 상태 확인 실패",e.Message,true);}}
  void SetHotkey(Feature f,Dictionary<string,object> p){if(f.game=="elden")throw new InvalidOperationException("엘든 링 단축키는 연결 준비 후 사용할 수 있습니다.");int vk=(int)Num(p,"vk"),mod=p.ContainsKey("mod")?(int)Num(p,"mod"):0;if(vk<0||vk>255||mod<0||mod>7)throw new ArgumentOutOfRangeException("hotkey");if(vk!=0){if(vk<96&&mod==0)throw new ArgumentException("문자 키에는 Ctrl, Alt, Shift를 함께 지정하세요.");if(settings.Keys.Any(x=>x.Key.StartsWith("EU4_")==(f.game=="eu4")&&x.Key!=f.id&&x.Value.Vk==vk&&x.Value.Mod==mod))throw new ArgumentException("이미 사용 중인 단축키입니다.");settings.Keys[f.id]=new Binding{Key=f.id,Vk=vk,Mod=mod};}else settings.Keys.Remove(f.id);UnregisterKeys();Save();}
  void ResetGameSettings(Dictionary<string,object> p){
   RequireIdle();
   if(Str(p,"game")!=game)throw new ArgumentException("현재 게임과 일치하지 않습니다.");
   if(session!=null||eu4Pid!=0)throw new InvalidOperationException("게임 연결을 해제한 후 초기화하세요.");
   var local=features.Where(item=>item.game==game).ToArray();
   switch(Str(p,"section")){
    case "pins":
     settings.Pins.RemoveAll(key=>key.StartsWith(game+":",StringComparison.Ordinal));
     break;
    case "hotkeys":
     if(game=="elden")throw new InvalidOperationException("이 게임은 단축키를 지원하지 않습니다.");
     UnregisterKeys();
     foreach(var item in local)settings.Keys.Remove(item.id);
     if(game=="eu5")settings.Keys["A1"]=new Binding{Key="A1",Vk=104};
     if(game=="eu4"){
      settings.Keys["EU4_general"]=new Binding{Key="EU4_general",Vk=118};
      settings.Keys["EU4_admiral"]=new Binding{Key="EU4_admiral",Vk=119};
     }
     break;
    case "values":
     var defaults=json.Deserialize<List<Feature>>(File.ReadAllText(Path.Combine(root,"resources","features.json")))
      .Where(item=>item.game==game).ToDictionary(item=>item.id,item=>item.value);
     if(settings.SavedModes.ContainsKey(game))settings.SavedModes[game].Clear();
     foreach(var item in local){item.value=defaults[item.id];settings.Values.Remove(game+":"+item.id);}
     break;
    default:throw new ArgumentException("초기화할 항목을 확인하세요.");
   }
   Save();
  }
  bool HotkeysAllowed(){uint pid;GetWindowThreadProcessId(GetForegroundWindow(),out pid);return !fixture&&!shuttingDown&&settings.Hotkeys&&!settings.MutedHotkeys.Contains(game)&&settings.Offline&&(session!=null||eu4Pid!=0)&&!scanning&&!draining&&selected!=null&&pid==selected.Id;}
  static bool KeyDown(int vk){return (GetAsyncKeyState(vk)&0x8000)!=0;}
  bool BindingDown(Binding b){if(pad.Handles(b.Vk))return pad.Held(b.Vk)&&PadMods()==b.Mod&&!KeyDown(91)&&!KeyDown(92);int mods=(KeyDown(0x12)?1:0)|(KeyDown(0x11)?2:0)|(KeyDown(0x10)?4:0);return KeyDown(b.Vk)&&mods==b.Mod&&!KeyDown(0x5b)&&!KeyDown(0x5c);}
  void RegisterKeys(){
   if(fixture)return;
   if(!HotkeysAllowed()){UnregisterKeys();return;}
   if(registered.Count!=0)return;
   int digits=0,id=1;
   var active=new List<Binding>();
   foreach(var pair in settings.Keys){
    var f=features.FirstOrDefault(x=>x.game==game&&x.id==pair.Key);
    if(f==null||!Ready(f))continue;
    var b=pair.Value;active.Add(b);
    if((b.Mod&4)!=0&&b.Vk>=96&&b.Vk<=105)digits|=1<<(b.Vk-96);
   }
   if(!SetPad(digits))message="Shift 숫자패드 입력을 등록하지 못했습니다.";
   foreach(var b in active){
    if(pad.Handles(b.Vk)||RegisterHotKey(keysWindow.Handle,id,(uint)b.Mod|0x4000,(uint)b.Vk))registered[id]=b;
    id++;
   }
  }
  void UnregisterKeys(){
   heldKey.Stop();
   foreach(var entry in registered)if(!pad.Handles(entry.Value.Vk))UnregisterHotKey(keysWindow.Handle,entry.Key);
   registered.Clear();SetPad(0);
  }
  async void OnHotkey(int id){Binding b;if(!registered.TryGetValue(id,out b)||!HotkeysAllowed()||busy)return;var f=features.FirstOrDefault(x=>x.game==game&&x.id==b.Key);if(f==null||!Ready(f))return;heldKey.Press(id,game!="eu4"&&HeldHotkey.CanRepeat(f.kind)&&BindingDown(b),keyClock.ElapsedMilliseconds);await ApplyHotkey(f,id);}
  async Task ApplyHotkey(Feature f,int id){try{await Apply(f,null);}catch(Exception e){heldKey.Stop();Notice("적용 안 됨",e.Message,true);}finally{heldKey.Completed(id,keyClock.ElapsedMilliseconds);}EmitState();}
  async void OnHoldTick(object sender,EventArgs args){int id=heldKey.Id;if(id==0)return;Binding b;if(!registered.TryGetValue(id,out b)){heldKey.Stop();return;}var f=features.FirstOrDefault(x=>x.game==game&&x.id==b.Key);bool allowed=HotkeysAllowed()&&f!=null&&Ready(f)&&HeldHotkey.CanRepeat(f.kind);if(heldKey.Poll(keyClock.ElapsedMilliseconds,BindingDown(b),allowed,busy))await ApplyHotkey(f,id);}
  void StopAdvanced(){if(officerRequest!=null)officerRequest.Cancel();foodGeneration++;foodEnabled=false;foodCancellation.Cancel();native.CancelPending();foodDay=int.MinValue;modifiers.Clear();supplyPreview="재화 상세 패널을 열면 공급 대상이 표시됩니다.";}
  void Detach(){CloseEu4();StopAdvanced();UnregisterKeys();if(connectCancellation!=null)connectCancellation.Cancel();if(morale!=null){try{morale.Dispose();}catch(Exception e){Log("Morale detach: "+e);Notice("사기 후크 복구 확인 실패",e.Message+" · 게임과 앱을 다시 실행하세요.",true);}morale=null;}if(session!=null){session.Dispose();session=null;}profile=null;addresses.Clear();sessionTicks=0;countryRoot=cultureRoot=0;cultureId=0;country="";}
  async Task CancelAndDetach(){draining=true;StopAdvanced();UnregisterKeys();if(morale!=null&&morale.Enabled){try{morale.SetEnabled(false);}catch(Exception e){Log("Morale stop: "+e);Notice("사기 충전 중지 확인 실패",e.Message,true);}}if(connectCancellation!=null)connectCancellation.Cancel();try{while(busy||scanning)await Task.Delay(25);Detach();RefreshProcess();}finally{draining=false;}}
  async Task Shutdown(){if(shuttingDown)return;shuttingDown=true;timer.Stop();holdTimer.Stop();heldKey.Stop();await CancelAndDetach();try{Save();}catch(Exception e){Log("Save: "+e);}ExitThread();}
  protected override void Dispose(bool disposing){if(disposing&&!disposed){disposed=true;timer.Dispose();holdTimer.Dispose();heldKey.Stop();StopAdvanced();if(!busy&&!scanning)Detach();if(selected!=null)selected.Dispose();keysWindow.Dispose();dispatcher.Dispose();foodCancellation.Dispose();}base.Dispose(disposing);}
 }
}
