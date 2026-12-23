const {spawn} = require('node:child_process');
const {EventEmitter} = require('node:events');
const {createInterface} = require('node:readline');
class EngineClient extends EventEmitter {
  constructor(executable, args, options={}) {
    super(); this.pending = new Map(); this.sequence = 0; this.closed = false;
    this.process = spawn(executable,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],...options});
    this.lines = createInterface({input:this.process.stdout});
    this.lines.on('line',line=>this.receive(line));
    this.process.stderr.on('data',data=>this.emit('log',data.toString('utf8')));
    this.process.on('error',error=>this.fail(error));
    this.process.on('exit',(code,signal)=>this.fail(new Error(`트레이너 엔진이 종료되었습니다 (${code ?? signal}).`)));
  }
  receive(line) {
    if (!line.trim()) return;
    let item; try { item=JSON.parse(line.replace(/^\uFEFF/,'')); } catch {this.emit('log','Invalid engine message\n');return;}
    if(item.event) {this.emit('event',item);return;}
    const pending=this.pending.get(String(item.id)); if(!pending)return;
    this.pending.delete(String(item.id)); clearTimeout(pending.timer);
    if(item.ok) pending.resolve(item.result); else pending.reject(new Error(typeof item.error==='string'?item.error:item.error?.message||'엔진 요청에 실패했습니다.'));
  }
  request(method,params={},timeout=45000) {
    if(this.closed)return Promise.reject(new Error('트레이너 엔진에 연결되지 않았습니다.'));
    const id=String(++this.sequence);
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('응답 확인 시간이 지났습니다. 실행 결과를 확인하기 전에는 반복 적용하지 마세요.'));},timeout);
      this.pending.set(id,{resolve,reject,timer});
      this.process.stdin.write(JSON.stringify({id,method,params})+'\n','utf8',error=>{
        if(error){clearTimeout(timer);this.pending.delete(id);reject(error);}
      });
    });
  }
  fail(error) {
    if(this.closed)return;this.closed=true;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();
    this.emit('event',{event:'engineError',data:{message:error.message}});
  }
  async shutdown() {
    if(this.closed)return;
    await this.request('shutdown',{},15000);
    this.process.stdin.end();
  }
}
module.exports={EngineClient};
