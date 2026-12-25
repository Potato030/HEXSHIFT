import {games, type GameId, type Snapshot, type Notice} from './model';
import type {DesktopOptions, UpdateState, GameInfo, GameSource, PlayProgress} from '../shared/types';
import type {IconName} from './Icon';
import type {LibraryGame} from './libraryModel';

export const sections = [
  ['general','일반','settings'], ['custom','커스터마이제이션','sliders'], ['game','게임 설정','grid'],
  ['sessions','세션 기록','clock'], ['access','접근성','access'], ['alerts','알림','bell'],
] as const satisfies ReadonlyArray<readonly [string,string,IconName]>;
export type Section = typeof sections[number][0];
export type Menu = 'camera' | 'save' | 'gameHelp' | 'options';
export type Group = 'source' | 'display' | 'mods' | 'alerts' | 'version';
export type ListOption = 'hiddenKeys'|'hiddenArt'|'hiddenGames'|'mutedToasts'|'favorites';
export type HistoryItem = Notice & {time:number};
export type Session = {game:GameId; start:number; end?:number};

export type Context = {
  state: Snapshot|null; game: GameId; working:boolean; options:DesktopOptions; update:UpdateState|null;
  change:(patch:Partial<DesktopOptions>)=>void; toggleList:(name:ListOption)=>void;
  run:(method:string,params?:Record<string,unknown>)=>Promise<Snapshot|null>;
  check:()=>void; pick:(file?:File)=>void; report:(e:unknown)=>void; help:()=>void;
  open:(page:Section)=>void; connect:()=>void;
  source:GameSource; play:(auto?:boolean)=>void; progress:PlayProgress|null; cancelPlay:()=>void; incompatible:boolean;
  selectSource:(source:GameSource)=>void; plain?:LibraryGame;
  info:GameInfo|null; events:HistoryItem[]; sessions:Session[]; clearEvents:()=>void; clearSessions:()=>void;
};

export function pathFor(state:Snapshot|null) {
  if (!state) return '';
  return state.game==='eu4'?state.settings.eu4Path:state.game==='eu5'?state.settings.eu5Path:state.settings.eldenPath;
}
export function titleFor(id:GameId) { return games.find(item=>item.id===id)?.title || id; }
export function clockText(ms:number) {
  const seconds = Math.floor(Math.max(0,ms)/1000);
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60].map(v=>String(v).padStart(2,'0')).join(':');
}
export function setMembership<T extends string>(ids:T[], game:T) {
  return ids.includes(game)?ids.filter(id=>id!==game):[...ids, game];
}
export function playLabel(state:Snapshot|null,progress:PlayProgress|null){
  if(progress) return {opening:'실행 중',launcher:'실행 대기',confirm:'확인 대기',loading:'로딩 중',connecting:'연결 중',canceling:'취소 중'}[progress.phase];
  if(state?.scanning)return '연결 취소';
  if(state?.connected)return '연결됨';
  return state?.processRunning?'연결':'플레이';
}
export function playHint(progress:PlayProgress) {
  const source=progress.source==='steam'?'Steam':'등록된 실행 파일';
  switch(progress.phase){
    case 'opening':return source+'에서 게임을 실행하고 있습니다.';
    case 'launcher':return '게임이 시작되기를 기다리고 있습니다. 런처가 열리면 게임을 실행하세요.';
    case 'confirm':return '싱글플레이 전용임을 확인하면 게임을 불러온 뒤 자동으로 연결합니다.';
    case 'loading':return '싱글플레이를 불러오면 자동 연결됩니다. 다시 누를 필요가 없습니다.';
    case 'connecting':return '게임 버전과 플레이 국가를 확인하고 있습니다.';
    case 'canceling':return '자동 연결을 중지하고 있습니다.';
  }
}
export function nextSessions(previous:Session[], active:GameId|null, now:number):Session[] {
  const first = previous[0];
  if (first && first.end==null && active===first.game) return previous;
  const history = first && first.end==null ? [{...first,end:now}, ...previous.slice(1)] : previous;
  return active?[{game:active,start:now}, ...history].slice(0,20):history;
}
export function pushEvent(previous:HistoryItem[], entry:HistoryItem) {
  const first = previous[0];
  if(first && entry.heading===first.heading && entry.message===first.message && entry.time-first.time<1500) return previous;
  return [entry,...previous].slice(0,30);
}

export function savedEffects(state:Snapshot|null) {
  const saved=state?.settings.savedModes;
  if (!state || !saved) return [];
  return state.features.filter(f=>f.game===state.game && f.mode==='external' &&
    f.status!=='experimental-validation-hold' && (f.kind==='modifier'||f.kind==='toggle') &&
    Object.hasOwn(saved,f.id) && Number.isFinite(saved[f.id]) && saved[f.id]>=f.min && saved[f.id]<=f.max)
    .map(f=>({feature:f, value:saved[f.id], available:!!(state.offline && state.connected && state.processId>0 && state.country && f.ready && !f.enabled)}));
}
export function connectionId(state:Snapshot|null) {
  return state?.connected ? [state.game, state.processId, state.country].join('/') : '';
}
