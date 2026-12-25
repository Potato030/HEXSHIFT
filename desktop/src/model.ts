import catalog from '../shared/games.json';
import type {Eu5Profile} from '../shared/types';

export type GameId = keyof typeof catalog;
export type Feature = {
  id: string; label: string; group: string; game: GameId; kind: string; mode: string; status: string;
  step: number; min: number; max: number; value: number; unitScale: number;
  enabled: boolean; ready: boolean; current?: number | string | null;
  hotkey?: { vk: number; mod: number; label: string } | null; pinned: boolean; hint: string;
};
export type Snapshot = {
  eu5Profile?:Eu5Profile|null;
  game: GameId; connected: boolean; busy: boolean; scanning: boolean; processRunning: boolean;
  processId: number; country: string; status: string; message: string; offline: boolean;
  settings: { sound: boolean; toasts: boolean; hotkeys: boolean; gameHotkeys:boolean; savedModes:Record<string,number>|null; eu5Path: string; eu4Path?:string; eldenPath: string; pins: string[] };
  features: Feature[];
};
export type Notice = { heading: string; message: string; error: boolean };
export type View = 'custom' | 'supported' | 'pinned' | 'experimental' | 'library';
// While the game is closed, preview the selected installation's capabilities.
// A running session always takes precedence over the last library refresh.
export function previewEu5Build(state:Snapshot|null,installed?:Eu5Profile):Snapshot|null {
  if(!state || state.game!=='eu5' || state.connected || state.eu5Profile || !installed?.resourceIds)return state;
  const available=new Set(installed.resourceIds);
  return {...state,eu5Profile:installed,features:state.features.map(f=>
    f.game!=='eu5'||available.has(f.id)?f:{...f,ready:false,enabled:false,status:'experimental-validation-hold',
      hint:'Steam 빌드 '+installed.steamBuild+'에서 재검증 대기 중입니다. 기존 단축키와 저장값은 유지됩니다.'})};
}
export function disconnectedSnapshot(snapshot: Snapshot, message: string): Snapshot {
  return { ...snapshot, eu5Profile:null, connected: false, busy: false, scanning: false, status: '트레이너 연결 끊김', message,
    features: snapshot.features.map(feature => ({ ...feature, ready: false })) };
}
export const games: Array<{id:GameId;title:string;initials:string;subtitle:string;badge:string;genres?:string[];steamId?:string}> =
  (Object.keys(catalog) as GameId[]).map(id => ({ ...catalog[id], id }));
export function precision(step: number): number { return Math.min(6, (String(step).split('.')[1] || '').length); }
export function formatValue(value: number, step: number): string { return value.toFixed(precision(step)); }
export function boundedValue(text: string, feature: Pick<Feature, 'min' | 'max' | 'step'>): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return Number(Math.min(feature.max, Math.max(feature.min, value)).toFixed(precision(feature.step)));
}
export function steppedValue(value: number, direction: number, feature: Pick<Feature, 'min' | 'max' | 'step'>): number {
  return boundedValue(String(value + direction * feature.step), feature)!;
}
export function visibleFeatures(features: Feature[], game: GameId, view: View, search: string): Feature[] {
  const query = search.trim().toLocaleLowerCase();
  return features.filter(f => f.game === game && (view !== 'pinned' || f.pinned)
    && (view !== 'supported' || f.status!=='experimental-validation-hold')
    && (view !== 'experimental' || f.status.startsWith('experimental-'))
    && (!query || `${f.label} ${f.group}`.toLocaleLowerCase().includes(query)));
}
export function hotkeyFromEvent(event: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & {location?:number}, selected = 0): { vk: number; mod: number } | null {
  if (event.metaKey || ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null;
  const mod = (selected & 7) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 1 : 0) | (event.shiftKey ? 4 : 0);
  let vk = 0;
  const navigation = ['Insert','End','ArrowDown','PageDown','ArrowLeft','Clear','ArrowRight','Home','ArrowUp','PageUp'];
  if (event.location === 3 && navigation.includes(event.key)) vk = 96 + navigation.indexOf(event.key);
  else if (event.location === 3 && /^[0-9]$/.test(event.key)) vk = 96 + Number(event.key);
  else if (/^Numpad[0-9]$/.test(event.code)) vk = 96 + Number(event.code.slice(-1));
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) vk = 111 + Number(event.code.slice(1));
  else if (/^Key[A-Z]$/.test(event.code)) vk = event.code.charCodeAt(3);
  else if (/^Digit[0-9]$/.test(event.code)) vk = event.code.charCodeAt(5);
  else vk = ({ NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109, NumpadDecimal: 110, NumpadDivide: 111, Space: 32, Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Minus: 189, Equal: 187, BracketLeft: 219, BracketRight: 221, Backslash: 220, Semicolon: 186, Quote: 222, Comma: 188, Period: 190, Slash: 191, Backquote: 192 } as Record<string, number>)[event.code] || 0;
  // Remote keyboards may supply a logical key without a hardware scan code.
  if (!vk && /^F([1-9]|1[0-9]|2[0-4])$/.test(event.key)) vk = 111 + Number(event.key.slice(1));
  if (!vk && mod && /^[a-z0-9]$/i.test(event.key)) vk = event.key.toUpperCase().charCodeAt(0);
  return vk && (vk >= 96 || mod) ? { vk, mod } : null;
}
