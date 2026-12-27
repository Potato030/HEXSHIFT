import registry from '../shared/catalog.generated.json';
import type { GameId, Snapshot, Store } from '../shared/types';

export type GameTool = 'leaders' | 'mods';
type FeatureEffect = {
  text: string;
  negative?: string;
  zero?: string;
  unit?: string;
  scale?: number;
};
type GameDefinition = {
  title: string;
  initials: string;
  genres: string[];
  kind: string;
  steamId: string;
  installDir: string;
  executable: string;
  subtitle: string;
  badge: string;
  tool?: GameTool;
  assistedLaunch?: boolean;
  saveExtension?: string;
  diagnostics?: boolean;
  repeat?: boolean;
  profile?: string;
  preferSteamArt?: boolean;
  stores?: Partial<Record<Store, string>>;
  help?: string[];
  effects?: Record<string, FeatureEffect>;
};

// The generator validates enum values and module ownership before TypeScript runs.
const catalog = registry.games as Record<GameId, GameDefinition>;
export const defaultGame = registry.defaultGame as GameId;
export const definition = (id: GameId) => catalog[id];
export const isTrainer = (id: GameId) => definition(id).kind === 'trainer';
export const executableName = (id: GameId) => definition(id).executable.split('/').at(-1)!;
export const titleFor = (id: GameId) => definition(id)?.title || id;
export const pathFor = (state: Snapshot | null) => state?.settings.paths?.[state.game] || '';
export const games = (Object.keys(catalog) as GameId[]).map((id) => ({ ...catalog[id], id }));
