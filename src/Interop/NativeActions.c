#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <stddef.h>

#define MESSAGE_NAME L"HEXSHIFT.NativeActions.v2"
#define MAGIC 0x59484338
typedef struct {
 uint32_t magic,version,pid,nonce;
 volatile LONG state; /* 1 queued, 2 executing, 3 complete, 4 failed, 5 canceled */
 int32_t operation,country;
 uint32_t error;
 char message[2048];
 int32_t modifier,padding;
 int64_t valueRaw;
} Request;
_Static_assert(sizeof(Request)==2096 && offsetof(Request,valueRaw)==2088,"IPC layout must match managed client");
typedef struct { void *data; int32_t length; uint32_t capacity; } GameString;
typedef struct { GameString *data; int32_t capacity,count; void *allocator; } GameArray;
typedef struct { uint8_t success,pad[7]; GameString message; } GameResult;
static const char *court="if = { limit = { is_ai = no is_multiplayer_session = no } create_character = { age = 30 adm = 99 dip = 99 mil = 99 } }";
/* Match the internal book's country -> create -> unit flow. A missing saved
   scope must never reach set_as_commander (including the console preview pass). */
static const char *commanders="if = { limit = { is_ai = no is_multiplayer_session = no } every_army = { limit = { has_commander = no } root = { create_character = { age = 30 mil = 90 trait_category = general save_scope_as = yh_native_general } } if = { limit = { exists = scope:yh_native_general has_commander = no } set_as_commander = scope:yh_native_general } } every_navy = { limit = { has_commander = no } root = { create_character = { age = 30 mil = 90 trait_category = admiral save_scope_as = yh_native_admiral } } if = { limit = { exists = scope:yh_native_admiral has_commander = no } set_as_commander = scope:yh_native_admiral } } }";
__declspec(dllexport) const char *ActionScript(int operation){return operation==1?court:operation==2?commanders:NULL;}
static uintptr_t q(uintptr_t p){return *(uintptr_t*)p;}
static int32_t i(uintptr_t p){return *(int32_t*)p;}
static int fail(Request *r,uint32_t code,const char *message){r->error=code;snprintf(r->message,sizeof(r->message),"%s",message);return 0;}
#include "../../games/eu5/interop/NativeEngine.h"
#ifndef YH_ACTION_FIXTURE
#include "../../games/eu4/interop/Eu4Leaders.h"
#endif
static int definition_present(uintptr_t base,uintptr_t db,int id){
 char wanted[40];snprintf(wanted,sizeof(wanted),"yh_native_v1_a%d",id);
 int count=i(db+0xa4);if(count<0||count>100000)return 0;uintptr_t list=q(db+0x98);
 for(int n=0;n<count;n++){uintptr_t def=q(list+n*8);if(!def||q(def)!=base+0xccb0c88)continue;GameString *name=(GameString*)(def+0x18);uint8_t flags=((uint8_t*)name)[15];int length=flags&0x80?name->length:flags&15;const char *data=flags&0x80?name->data:(char*)name;if(length==(int)strlen(wanted)&&!memcmp(data,wanted,length))return 1;}return 0;
}
static int definitions(uintptr_t base,Request *r){
 uintptr_t ref=((uintptr_t(*)(void*))(base+0x6ec750))((void*)(base+0xfad3628));uintptr_t db=ref?q(ref):0;
 if(!db||q(db)!=base+0xca81548)return fail(r,7,"Modifier database layout mismatch");
 int ready=1;for(int id=12;id<=20;id++)ready&=definition_present(base,db,id);if(ready)return 1;
 HMODULE module=NULL;GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,(LPCWSTR)(uintptr_t)&definitions,&module);
 wchar_t path[32768];if(!GetModuleFileNameW(module,path,32768))return fail(r,7,"Trainer resource path unavailable");wchar_t *slash=wcsrchr(path,L'\\');if(!slash)return fail(r,7,"Trainer resource path invalid");*slash=0;slash=wcsrchr(path,L'\\');if(!slash)return fail(r,7,"Trainer resource path invalid");wcscpy(slash,L"\\resources\\native-country-modifiers.txt");
 if(GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES)return fail(r,7,"Trainer modifier resource missing");
 /* 6ed5b0 is a VFS hot-reload entry, not a Win32 filename loader. Read our own
    resource and feed the same database entry reader through a memory parser. */
 HANDLE file=CreateFileW(path,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,NULL);
 if(file==INVALID_HANDLE_VALUE)return fail(r,7,"Cannot read trainer modifier resource");
 DWORD size=GetFileSize(file,NULL),got=0;char text[16385];
 int read=size>0&&size<=16384&&ReadFile(file,text,size,&got,NULL)&&got==size;CloseHandle(file);
 if(!read)return fail(r,7,"Trainer modifier resource size/read mismatch");text[size]=0;
 if(!load_definitions_from_memory(base,db,text,size,r))return 0;
 for(int id=12;id<=20;id++)if(!definition_present(base,db,id))return fail(r,7,"Engine did not register trainer modifier definitions; no modifier applied");return 1;
}
static int build_script(Request *r,char *script,size_t size){
 const char *fixed=ActionScript(r->operation);if(fixed){snprintf(script,size,"%s",fixed);return 1;}
 if(r->operation==3||r->operation==4){if(r->modifier<12||r->modifier>20||r->valueRaw < -90000 || r->valueRaw>10000000000LL)return fail(r,2,"Modifier arguments out of range");
  char value[64];int64_t v=r->valueRaw;snprintf(value,sizeof(value),"%s%lld.%05lld",v<0?"-":"",(long long)(v<0?-v:v)/100000,(long long)(v<0?-v:v)%100000);
  if(r->operation==4||v==0)snprintf(script,size,"if = { limit = { has_country_modifier = yh_native_v1_a%d } remove_country_modifier = yh_native_v1_a%d }",r->modifier,r->modifier);
  else snprintf(script,size,"if = { limit = { has_country_modifier = yh_native_v1_a%d } remove_country_modifier = yh_native_v1_a%d } add_country_modifier = { modifier = yh_native_v1_a%d years = -1 size = %s }",r->modifier,r->modifier,r->modifier,value);return 1;
 }
 if(r->operation==5){if(r->valueRaw<0||r->valueRaw>100000)return fail(r,2,"Food amount out of range");snprintf(script,size,"every_province = { change_province_food_percentage = %lld.%05lld } every_army = { add_food_percentage = %lld.%05lld }",(long long)r->valueRaw/100000,(long long)r->valueRaw%100000,(long long)r->valueRaw/100000,(long long)r->valueRaw%100000);return 1;}return fail(r,2,"Unknown action");
}
#ifdef YH_ACTION_FIXTURE
static LONG fixture_executions;
#endif
static int execute(Request *r){
#ifdef YH_ACTION_FIXTURE
 if(r->operation==997){snprintf(r->message,sizeof(r->message),"executions=%ld",fixture_executions);return 1;}
 InterlockedIncrement(&fixture_executions);
 if(r->operation==999){Sleep(200);return fail(r,999,"fixture failure");}
 char script[4096];if(!build_script(r,script,sizeof(script)))return 0;
 snprintf(r->message,sizeof(r->message),"fixture action %d on thread %lu: %s",r->operation,GetCurrentThreadId(),script);return 1;
#else
 uintptr_t base=(uintptr_t)GetModuleHandleW(NULL);
 wchar_t path[MAX_PATH];if(!GetModuleFileNameW(NULL,path,MAX_PATH))return fail(r,1,"Game path unavailable");
 wchar_t *name=wcsrchr(path,L'\\');if(name&&!_wcsicmp(name+1,L"eu4.exe")&&eu4_officer(r->operation))return eu4_recruit(r,base);
 if(!name||_wcsicmp(name+1,L"eu5.exe"))return fail(r,1,"Wrong executable");
 const unsigned char signature[]={0x55,0x41,0x57,0x41,0x56,0x41,0x55,0x41,0x54,0x56,0x57,0x53,0x48,0x81,0xec,0x18};
 if(memcmp((void*)(base+0x97cf080),signature,sizeof(signature)))return fail(r,1,"Unsupported game code");
 uintptr_t manager=q(base+0xfaeae78),world=manager?q(manager+0x18):0;
 if(!world||i(world+0x494)!=1)return fail(r,3,"Single player required");
 uintptr_t list=q(world+0x488),player=list?q(list):0;
 if(!player||q(player)!=base+0xcbb2a88||i(player+0x50)!=i(world+0x4a0)||(*(uint8_t*)(player+0x28)&0x20)||i(player+0x38)!=r->country)return fail(r,3,"Local player changed");
 /* Only the engine console callback may enter here. One-off actions and database
    changes still require pause. Food is dispatched by the engine command queue. */
 if(r->operation!=5&&*(uint8_t*)(manager+0x20)!=1)return fail(r,4,"Pause the game before applying this test action");
 char script[4096];if(!build_script(r,script,sizeof(script)))return 0;
 if((r->operation==3||r->operation==4)&&!definitions(base,r))return 0;
 GameString text={(void*)script,(int32_t)strlen(script),0xc0000000U+(uint32_t)strlen(script)+1};
 GameArray args={&text,1,1,NULL};GameResult result={0};
 typedef GameResult *(*Effect)(GameResult*,const GameArray*,void*);
 ((Effect)(base+0x97cf080))(&result,&args,NULL);
 uint8_t flags=((uint8_t*)&result.message)[15];
 const char *message=flags&0x80?(const char*)result.message.data:(const char*)&result.message;
 int length=flags&0x80?result.message.length:flags&15;
 if(length<0||length>1048576)length=0;if(length>2047)length=2047;
 if(length&&message)memcpy(r->message,message,(size_t)length);r->message[length]=0;
 if((flags&0xc0)==0x80&&result.message.data)((void(*)(void*))(base+0xb00c6c0))(result.message.data);
 if(!result.success){r->error=5;return 0;}return 1;
#endif
}
typedef GameResult *(*EffectCallback)(GameResult*,const GameArray*,void*);
GameResult *YhQueuedEffect(GameResult *result,const GameArray *args,void *context);
static uintptr_t effect_slot;
static uint32_t queued_nonce;
static void restore_effect_slot(void){
#ifndef YH_ACTION_FIXTURE
 if(effect_slot)InterlockedCompareExchangePointer((void*volatile*)effect_slot,(void*)((uintptr_t)GetModuleHandleW(NULL)+0x97cf080),(void*)&YhQueuedEffect);
#endif
 effect_slot=0;queued_nonce=0;
}
static void process_queued(uint32_t nonce){
 wchar_t mapping[96];swprintf(mapping,96,L"Local\\HEXSHIFT.Action.%lu.%08lx",GetCurrentProcessId(),(unsigned long)nonce);
 HANDLE h=OpenFileMappingW(FILE_MAP_ALL_ACCESS,FALSE,mapping);if(!h)return;
 Request *r=(Request*)MapViewOfFile(h,FILE_MAP_ALL_ACCESS,0,0,sizeof(Request));
 if(r){if(r->magic==MAGIC&&r->version==2&&r->pid==GetCurrentProcessId()&&r->nonce==nonce&&InterlockedCompareExchange(&r->state,2,1)==1){
   int okay=0;__try{okay=execute(r);}__except(EXCEPTION_EXECUTE_HANDLER){fail(r,6,"Game action raised an exception; do not retry automatically");}
   MemoryBarrier();InterlockedExchange(&r->state,okay?3:4);
  }UnmapViewOfFile(r);
 }CloseHandle(h);
}
static int string_equals(const GameString *s,const char *value){
 uint8_t flags=((const uint8_t*)s)[15];int n=flags&0x80?s->length:flags&15;
 const char *p=flags&0x80?s->data:(const char*)s;
 return n==(int)strlen(value)&&p&&!memcmp(p,value,n);
}
/* This callback is reached by the engine's normal console command processing,
   never directly by the WH_GETMESSAGE handler. Other console effects pass through. */
GameResult *YhQueuedEffect(GameResult *result,const GameArray *args,void *context){
 uintptr_t base=(uintptr_t)GetModuleHandleW(NULL);char token[40];snprintf(token,sizeof(token),"__yh_v2_%08x",queued_nonce);
 if(queued_nonce&&args&&args->count==1&&string_equals(args->data,token)){
  uint32_t nonce=queued_nonce;restore_effect_slot();process_queued(nonce);
  memset(result,0,sizeof(*result));result->success=1;return result;
 }
 return ((EffectCallback)(base+0x97cf080))(result,args,context);
}
static int enqueue(Request *r){
#ifdef YH_ACTION_FIXTURE
 HMODULE pinned=NULL;GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,(LPCWSTR)(uintptr_t)&YhQueuedEffect,&pinned);
 if(r->operation==998){
  wchar_t name[96];swprintf(name,96,L"Local\\HEXSHIFT.FixtureQueued.%lu",GetCurrentProcessId());
  HANDLE event=OpenEventW(EVENT_MODIFY_STATE,FALSE,name);if(event){SetEvent(event);CloseHandle(event);}Sleep(250);
 } /* cancellation while the engine queue is waiting */
 return PostThreadMessageW(GetCurrentThreadId(),WM_APP+119,(WPARAM)r->nonce,0)?1:fail(r,8,"Fixture queue failure");
#else
 /* EU4 handles its two fixed commands synchronously during the paused game loop. */
 if(eu4_officer(r->operation)){process_queued(r->nonce);return 1;}
 uintptr_t base=(uintptr_t)GetModuleHandleW(NULL),console=q(base+0xfada1d8),registry=q(base+0xfae09c0);
 if(!console||q(console)!=base+0xc43bc18||!registry)return fail(r,8,"Game command queue is unavailable");
 if(i(console+0x14)!=0||queued_nonce)return fail(r,8,"Another game command is pending; try again");
 int count=i(registry+0xc);uintptr_t list=q(registry);if(count<1||count>20000||!list)return fail(r,8,"Game command registry mismatch");
 uintptr_t slot=0;
 for(int n=0;n<count;n++){
  uintptr_t entry=list+n*0x120;
  if(string_equals((GameString*)(entry+8),"effect")){
   if(slot||q(entry+0x60)!=base+0x97cf080)return fail(r,8,"Effect callback changed; restart the game before testing");
   slot=entry+0x60;
  }
 }
 if(!slot)return fail(r,8,"Effect command not found");
 HMODULE pinned=NULL;
 if(!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,(LPCWSTR)(uintptr_t)&YhQueuedEffect,&pinned))return fail(r,8,"Cannot retain queued callback");
 queued_nonce=r->nonce;effect_slot=slot;
 if(InterlockedCompareExchangePointer((void*volatile*)slot,(void*)&YhQueuedEffect,(void*)(base+0x97cf080))!=(void*)(base+0x97cf080)){effect_slot=0;queued_nonce=0;return fail(r,8,"Effect callback ownership changed");}
 char command[64];snprintf(command,sizeof(command),"effect __yh_v2_%08x",r->nonce);
 GameString input={command,(int32_t)strlen(command),0xc0000000U+(uint32_t)strlen(command)+1};
 int accepted=0;__try{accepted=((uint8_t(*)(uintptr_t,const GameString*))(base+0x959f00))(console,&input);}
 __finally{if(!accepted)restore_effect_slot();}
 if(!accepted)return fail(r,8,"Game did not accept the queued action");return 1;
#endif
}
__declspec(dllexport) LRESULT CALLBACK YhActionHook(int code,WPARAM wp,LPARAM lp){
 if(code>=0&&wp==PM_REMOVE){MSG *msg=(MSG*)lp;
  if(msg->message==RegisterWindowMessageW(MESSAGE_NAME)){
   wchar_t mapping[96];swprintf(mapping,96,L"Local\\HEXSHIFT.Action.%lu.%08lx",GetCurrentProcessId(),(unsigned long)msg->wParam);
   HANDLE h=OpenFileMappingW(FILE_MAP_ALL_ACCESS,FALSE,mapping);
   if(h){Request *r=(Request*)MapViewOfFile(h,FILE_MAP_ALL_ACCESS,0,0,sizeof(Request));
    if(r){if(r->magic==MAGIC&&r->version==2&&r->pid==GetCurrentProcessId()&&r->nonce==(uint32_t)msg->wParam&&r->state==1){
      int okay=0;
      __try{okay=enqueue(r);}__except(EXCEPTION_EXECUTE_HANDLER){restore_effect_slot();fail(r,6,"Queuing raised an exception; restart before retrying");}
      if(!okay){MemoryBarrier();InterlockedCompareExchange(&r->state,4,1);}
     }UnmapViewOfFile(r);
    }CloseHandle(h);
   }
   msg->message=WM_NULL;msg->wParam=msg->lParam=0;
  }
#ifdef YH_ACTION_FIXTURE
  else if(msg->message==WM_APP+119){process_queued((uint32_t)msg->wParam);msg->message=WM_NULL;}
#endif
 }
 return CallNextHookEx(NULL,code,wp,lp);
}
BOOL WINAPI DllMain(HINSTANCE instance,DWORD reason,LPVOID reserved){if(reason==DLL_PROCESS_ATTACH)DisableThreadLibraryCalls(instance);return TRUE;}
