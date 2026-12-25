export type GameId = keyof typeof import('./games.json');
export interface Hotkey { vk: number; mod: number; label: string }
export type { Feature, Snapshot, Notice } from '../src/model';
import type { Snapshot } from '../src/model';
export interface HostEvent { event:string; data:any }
export type DesktopOptions = {
  minimizeOnClose:boolean; alwaysOnTop:boolean; startInLibrary:boolean; reduceMotion:boolean;
  contrast:boolean; largeText:boolean; theme:'mint'|'violet'|'blue'|'amber';
  position:'top'|'center'|'bottom'; duration:number; volume:number;
  hiddenGames:string[]; hiddenKeys:GameId[]; hiddenArt:string[]; mutedToasts:GameId[];
  favorites:string[]; localGames:GameId[]; customFiles:Partial<Record<GameId,string>>; rememberSolo:GameId[];
  libraryLayout:'list'|'grid'; librarySort:'recent'|'title';
};
export type GameSource='steam'|'local';
export type Store='steam'|'epic'|'gog';
export type PlayProgress={game:GameId;phase:'opening'|'launcher'|'confirm'|'loading'|'connecting'|'canceling';auto:boolean;source:GameSource};
export type UpdateState = { current:string; latest:string|null; status:string; description:string };
export type Eu5Profile = { steamBuild:string|null; resourceIds:string[]|null };
export type GameInfo = { installed:boolean; minutes:number|null; lastPlayed:number|null; compatible?:boolean|null; localCompatible?:boolean|null; profile?:Eu5Profile; localProfile?:Eu5Profile };
export type SteamEntry=GameInfo&{id:string;title:string;header?:string;cover?:string;hero?:string;initials?:string;genres?:string;source?:string};
export type LibraryInfo={games:Partial<Record<GameId,GameInfo>>;extra:SteamEntry[]};
export interface HEXSHIFTBridge {
  libraryInfo():Promise<LibraryInfo>;
  playExtra(id:string):Promise<void>;
  play(game:GameId,source:GameSource,auto:boolean):Promise<void>;
  cancelPlay():Promise<void>;
  playStatus():Promise<PlayProgress|null>;
  openStore(game:string,store:Store):Promise<void>;
  getOptions():Promise<DesktopOptions>;
  setOptions(delta:Partial<DesktopOptions>):Promise<DesktopOptions>;
  previewNotice():Promise<void>;
  writeVideo(chunk:Uint8Array):Promise<void>;
  finishVideo():Promise<string|null>;
  dropGamePath(game:GameId,file:File):Promise<Snapshot>;
  updateStatus():Promise<UpdateState>;
  checkUpdates():Promise<UpdateState>;
  installLeaders():Promise<void>;
  request(method:string, params?:Record<string,unknown>):Promise<any>;
  subscribe(listener:(event:HostEvent)=>void):()=>void;
  getAssets():Promise<string>;
  pickGamePath(game:GameId):Promise<Snapshot|null>;
  openInternalFolder():Promise<void>;
  windowAction(action:'minimize'|'maximize'|'close'|'quit'):Promise<void>;
}
declare global { interface Window { hexshift:HEXSHIFTBridge } }
