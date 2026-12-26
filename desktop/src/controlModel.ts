import type { GameId, Snapshot } from './model';
import type { DesktopOptions, UpdateState, GameInfo, GameSource, PlayProgress } from '../shared/types';
import type { IconName } from './Icon';
import type { LibraryGame } from './libraryModel';

export const sections = [
  ['general', '일반', 'settings'],
  ['custom', '커스터마이징', 'sliders'],
  ['game', '게임 설정', 'grid'],
  ['sessions', '세션 기록', 'clock'],
  ['access', '접근성', 'access'],
  ['alerts', '알림', 'bell'],
] as const satisfies ReadonlyArray<readonly [string, string, IconName]>;
export type Section = (typeof sections)[number][0];
export type Menu = 'camera' | 'save' | 'gameHelp' | 'options';
export type Group = 'source' | 'display' | 'mods' | 'alerts';
export type ListOption = 'hiddenKeys' | 'hiddenArt' | 'hiddenGames' | 'mutedToasts' | 'favorites';
import type { HistoryItem } from './notifications/history';
import type { Session } from './sessions/history';
export { type HistoryItem, pushEvent } from './notifications/history';
export { type Session, nextSessions } from './sessions/history';
export { savedEffects, connectionId } from './modes/saved';
export { playLabel, playHint } from './play/labels';
export { pathFor, titleFor } from './catalog';
export type Run = Context['run'];
export type Report = Context['report'];
export type Change = Context['change'];

export type Context = {
  gameTool?: { label: string; onClick: () => void; importSave?: () => void };
  state: Snapshot | null;
  game: GameId;
  working: boolean;
  options: DesktopOptions;
  update: UpdateState | null;
  change: (patch: Partial<DesktopOptions>) => void;
  toggleList: (name: ListOption) => void;
  run: (method: string, params?: Record<string, unknown>) => Promise<Snapshot | null>;
  check: () => void;
  pick: (file?: File) => void;
  report: (e: unknown) => void;
  help: () => void;
  open: (page: Section) => void;
  connect: () => void;
  source: GameSource;
  play: (auto?: boolean, onMissingSource?: () => void) => void;
  progress: PlayProgress | null;
  endPlay: () => void;
  incompatible: boolean;
  selectSource: (source: GameSource) => void;
  plain?: LibraryGame;
  info: GameInfo | null;
  events: HistoryItem[];
  sessions: Session[];
  clearEvents: () => void;
  clearSessions: () => void;
};

export function clockText(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}
export function setMembership<T extends string>(ids: T[], game: T) {
  return ids.includes(game) ? ids.filter((id) => id !== game) : [...ids, game];
}
