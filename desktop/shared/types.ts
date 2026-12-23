export type GameId = 'eu5' | 'eu4' | 'elden';
export interface Hotkey { vk: number; mod: number; label: string }
export interface Feature { id:string; label:string; group:string; game:GameId; kind:string; mode:string; status:string; step:number; min:number; max:number; value:number; unitScale:number; enabled:boolean; ready:boolean; current:number|null; hotkey:Hotkey|null; pinned:boolean; hint:string }
export interface Snapshot { game:GameId; connected:boolean; busy:boolean; scanning:boolean; processRunning:boolean; processId:number|null; country:string|null; status:string; message:string; offline:boolean; settings:{sound:boolean;toasts:boolean;hotkeys:boolean;eu5Path:string;eu4Path?:string; eldenPath:string;pins:string[]}; features:Feature[] }
export interface Notice { heading:string; message:string; error:boolean }
export interface HostEvent { event:string; data:any }
export interface HEXSHIFTBridge {
  request(method:string, params?:Record<string,unknown>):Promise<any>;
  subscribe(listener:(event:HostEvent)=>void):()=>void;
  getAssets():Promise<string>;
  pickGamePath(game:GameId):Promise<Snapshot|null>;
  openInternalFolder():Promise<void>;
  windowAction(action:'minimize'|'maximize'|'close'):Promise<void>;
}
declare global { interface Window { hexshift:HEXSHIFTBridge } }
