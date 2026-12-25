/* EU5 1.4.7 only. All entry points are pinned by the managed SHA-256 check and
   tests/check_native_engine_static.py. No game/mod files are installed. */
typedef struct {const char *data;int32_t length;uint8_t terminated,pad[3];} StringView;
typedef struct {
 __declspec(align(16)) unsigned char stream[0x40];
 __declspec(align(16)) unsigned char lexer[0x98];
 __declspec(align(16)) unsigned char parser[0x150];
 GameArray bytes;
 int streamReady,lexerReady,parserReady;
} MemoryParser;

static void parser_open(uintptr_t base,MemoryParser *p,char *text,int length){
 memset(p,0,sizeof(*p));
 StringView label={"HEXSHIFT/native-country-modifiers.txt",35,0,{0}};
 ((void(*)(void*,void*,uint8_t,uint8_t))(base+0xc8c640))(p->stream,&label,1,0);
 p->streamReady=1;
 *(uintptr_t*)p->stream=base+0xc4793d8; /* CMemoryReadStream */
 p->bytes=(GameArray){(GameString*)text,length+1,length+1,(void*)(base+0xec427a8)};
 *(void**)(p->stream+0x20)=&p->bytes;
 *(int32_t*)(p->stream+0x38)=-1; /* non-owning stream; buffer lives until close */
 ((void(*)(void*,void*,uint8_t))(base+0xd49b20))(p->lexer,p->stream,0);
 p->lexerReady=1;
 ((void(*)(void*,void*))(base+0xcda870))(p->parser,p->lexer);
 p->parserReady=1;
}
static void parser_close(uintptr_t base,MemoryParser *p){
 if(p->parserReady)((void(*)(void*))(base+0xcc6890))(p->parser);
 if(p->lexerReady)((void(*)(void*,uint32_t))(base+0xe16d50))(p->lexer,0);
 if(p->streamReady)((void(*)(void*,uint32_t))(base+0xe15be0))(p->stream,0);
}
static int parser_has_token(MemoryParser *p){
 uintptr_t lexer=*(uintptr_t*)(p->parser+0x20);
 if(!*(uint8_t*)(lexer+0x85)){
  uint8_t more=((uint8_t(*)(uintptr_t))q(q(lexer)+8))(lexer);
  *(uint8_t*)(lexer+0x86)=more;if(!more)*(int32_t*)(lexer+0x10)=0x13;
  *(uint8_t*)(lexer+0x85)=1;
 }
 return i(lexer+0x10)!=0x13;
}
static int load_definitions_from_memory(uintptr_t base,uintptr_t db,char *text,int length,Request *r){
 MemoryParser p={0};uint8_t previous=*(uint8_t*)(db+0xf6a);int loaded=0,okay=1;
 uintptr_t parsed[9]={0};uint32_t seen=0;
 /* Preserve the live builtin cache: the whole-DB post-load callback replaces
    it without repopulating the capital-terrain entries used by loaded games. */
 uintptr_t builtin_before=q(base+0xfb39718),builtin_array=0,builtin_entries[512];
 int builtin_count=0;
 if(!builtin_before)return fail(r,7,"Live builtin modifier cache unavailable");
 builtin_array=q(builtin_before+0x12f0);builtin_count=i(builtin_before+0x12fc);
 if(!builtin_array||builtin_count<1||builtin_count>512)return fail(r,7,"Live builtin modifier cache bounds mismatch");
 for(int n=0;n<builtin_count;n++)builtin_entries[n]=q(builtin_array+n*8);
 __try{
  parser_open(base,&p,text,length);
  *(uint8_t*)(db+0xf6a)=1; /* same scoped hot-reload flag as the original loader */
  while(parser_has_token(&p)){
   ((void(*)(void*))(base+0xcb9e50))(p.parser);
   const char *name=*(char**)(p.parser+0x30);
   if(!i((uintptr_t)p.parser+0x3c)||!name){okay=fail(r,7,"Empty modifier definition key");break;}
   int id=0,consumed=0;
   if(sscanf(name,"yh_native_v1_a%d%n",&id,&consumed)!=1||name[consumed]||id<12||id>20||loaded>=9||(seen&(1u<<(id-12)))){okay=fail(r,7,"Unexpected modifier definition key");break;}
   seen|=1u<<(id-12);
   StringView key={name,(int32_t)strlen(name),0,{0}};
   /* Same entry registration/parser used by the database file reader (6ee460).
      It allocates with the engine allocator and updates the engine name index. */
   uintptr_t definition=(uintptr_t)((void*(*)(uintptr_t,void*,void*))(base+0x6f01f0))(db,&key,p.parser);
   if(!definition||q(definition)!=base+0xccb0c88){okay=fail(r,7,"Registered modifier type mismatch");break;}
   int index=i(definition+0x10),count=i(db+0xa4);
   if(index<0||index>=count||q(q(db+0x98)+index*8)!=definition){okay=fail(r,7,"Registered modifier index mismatch");break;}
   parsed[loaded++]=definition;
  }
 }__finally{
  *(uint8_t*)(db+0xf6a)=previous;
  parser_close(base,&p);
 }
 if(!okay)return 0;if(loaded!=9)return fail(r,7,"Incomplete modifier definitions");
 /* Only finalize trainer definitions. Database-wide finalizer 6e7c1d0
    also invokes 49b7300 and destroys/recreates the live builtin cache. */
 for(int n=0;n<loaded;n++){
  uintptr_t definition=parsed[n];
  if(q(definition)!=base+0xccb0c88||q(q(definition)+8)!=base+0x6e746c0)return fail(r,7,"Modifier finalizer mismatch");
  ((void(*)(uintptr_t))q(q(definition)+8))(definition);
 }
 if(q(base+0xfb39718)!=builtin_before||q(builtin_before+0x12f0)!=builtin_array||i(builtin_before+0x12fc)!=builtin_count)
  return fail(r,6,"Builtin cache changed during modifier registration; restart game");
 for(int n=0;n<builtin_count;n++)if(q(builtin_array+n*8)!=builtin_entries[n])
  return fail(r,6,"Builtin definition reference changed; restart game");
 return 1;
}
