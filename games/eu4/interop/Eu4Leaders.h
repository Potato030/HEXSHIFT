/* EU4 1.37.5.0, offline campaign only. The only two allowed actions
   match the game's registered leader and admiral commands. No GUI input. */
enum { EU4_GENERAL=401, EU4_ADMIRAL=402 };
static int eu4_officer(int op){return op==EU4_GENERAL||op==EU4_ADMIRAL;}
typedef struct { char text[16]; uint64_t length,capacity; } EU4Word;
typedef struct { EU4Word *first,*last,*limit; } EU4Words;
typedef struct { uint8_t ok,pad[7]; EU4Word message; } EU4Reply;
_Static_assert(sizeof(EU4Word)==32 && sizeof(EU4Words)==24 && sizeof(EU4Reply)==40,"EU4 command layout");
static int eu4_words(int op,EU4Word words[5]){
 if(!eu4_officer(op))return 0;
 const char *parts[]={op==EU4_GENERAL?"leader":"admiral","9999","9999","9999",op==EU4_GENERAL?"9999":"30"};
 for(int j=0;j<5;j++){
  words[j]=(EU4Word){0};
  words[j].length=strlen(parts[j]);
  words[j].capacity=15;
  memcpy(words[j].text,parts[j],words[j].length);
 }
 return 1;
}
#ifndef YH_EU4_WORD_TEST
static int eu4_recruit(Request *r,uintptr_t base){
 EU4Word words[5];
 if(!eu4_words(r->operation,words))return fail(r,2,"Unknown officer");
 const IMAGE_NT_HEADERS64 *nt=(const IMAGE_NT_HEADERS64*)(base+((IMAGE_DOS_HEADER*)base)->e_lfanew);
 if(nt->FileHeader.TimeDateStamp!=0x66fe6ab9||nt->OptionalHeader.SizeOfImage!=0x25e0000||
    q(base+0x1721320)!=0x4c894810245c8948ULL||q(base+0x95660)!=0x8b4820ec83485340ULL)
  return fail(r,1,"EU4 1.37.5.0 required");
 uintptr_t game=q(base+0x233fe78),countries=q(base+0x233d8d0),commands=q(base+0x2357b58);
 if(!game||!countries||!commands||*(uint8_t*)(game+0x24d0)||*(uint8_t*)(commands+0x19))
  return fail(r,3,"Non-Ironman single player required");
 uintptr_t session=q(game+0x1e00);
 if(!session||q(session)!=base+0x1cb8460||!q(session+0x418)||*(uint8_t*)(q(session+0x418)+0x48)!=1)
  return fail(r,4,"Pause EU4 first");
 uintptr_t players=q(game+0x1d48),end=q(game+0x1d50);
 if(!players||end<=players||end-players>65536||(end-players)%4||r->country<0||r->country>=(int)((end-players)/4))
  return fail(r,3,"No local player");
 for(int n=0;n<(int)((end-players)/4);n++)
  if((i(players+4*n)!=0)!=(n==r->country))return fail(r,3,"Single player required");
 uintptr_t list=q(countries+0x118),country=list?q(list+8*r->country):0;
 if(!country||q(country+0x20)!=q(game+0x1e60)||(i(country+0x20)&0xffffff)!=r->modifier||
    *(int16_t*)(country+0x24)!=r->country||i(country+0x1fc8)<=0)
  return fail(r,3,"Country changed");
 /* Ask the normal command processor, including its mode and availability checks.
    Reject changed or ambiguous command entries before handing it the five words. */
 uintptr_t begin=q(commands),finish=q(commands+8);
 if(!begin||finish<=begin||finish-begin>4096*0xa8||(finish-begin)%0xa8)
  return fail(r,8,"EU4 command list unavailable");
 int matched=0;
 for(uintptr_t e=begin;e<finish;e+=0xa8){
  const char *name=(const char*)q(e+8);
  if(name&&_stricmp(name,words[0].text)==0){
   /* The live registry wraps the installed command in a shared adapter. */
   if(q(e+0x38)!=base+0x172b120||q(e+0x40)!=base+(r->operation==EU4_GENERAL?0xe75f90:0xe76300))return fail(r,8,"Officer command changed");
   matched++;
  }
 }
 if(matched!=1)return fail(r,8,"Officer command unavailable");
 EU4Words args={words,words+5,words+5};
 EU4Reply reply={0};
 typedef EU4Reply *(*EU4Dispatch)(uintptr_t,EU4Reply*,const EU4Words*);
 ((EU4Dispatch)(base+0x1721320))(commands,&reply,&args);
 /* Reply text belongs to EU4; release it using the game's string destructor. */
 ((void(*)(EU4Word*))(base+0x95660))(&reply.message);
 if(!reply.ok)return fail(r,5,"EU4 rejected officer command");
 snprintf(r->message,sizeof(r->message),"%s",words[0].text);
 return 1;
}
#endif
