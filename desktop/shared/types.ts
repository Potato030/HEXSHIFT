export type GameId = keyof (typeof import('./catalog.generated.json'))['games'];
export interface Hotkey {
  vk: number;
  mod: number;
  label: string;
}
export type Feature = {
  id: string;
  label: string;
  group: string;
  game: GameId;
  kind: string;
  mode: string;
  status: string;
  step: number;
  min: number;
  max: number;
  value: number;
  unitScale: number;
  unitLabel?: string | null;
  targets?: string[] | null;
  targetIndex?: number;
  warning?: string | null;
  unavailableReason?: string | null;
  canStopBusy?: boolean;
  enabled: boolean;
  appliedValue?: number | null;
  ready: boolean;
  current?: number | string | null;
  hotkey?: Hotkey | null;
  stepKeys?: boolean;
  decreaseHotkey?: Hotkey | null;
  pinned: boolean;
  hint: string;
};
export type Snapshot = {
  revision?: number;
  settingsWarning?: string | null;
  settingsReadOnly?: boolean;
  buildProfile?: BuildProfile | null;
  game: GameId;
  connected: boolean;
  busy: boolean;
  scanning: boolean;
  resuming?: boolean;
  canRetryLink?: boolean;
  processRunning: boolean;
  processId: number;
  country: string;
  status: string;
  message: string;
  offline: boolean;
  settings: {
    sound: boolean;
    toasts: boolean;
    hotkeys: boolean;
    gameHotkeys: boolean;
    savedModes: Record<string, number> | null;
    paths: Partial<Record<GameId, string>>;
    pins: string[];
  };
  features: Feature[];
};
export type Notice = { heading: string; message: string; error: boolean };
export interface HostEvent {
  event: string;
  data: any;
}
export type DesktopOptions = {
  settingsWarning?: string;
  settingsReadOnly?: boolean;
  minimizeOnClose: boolean;
  alwaysOnTop: boolean;
  startInLibrary: boolean;
  reduceMotion: boolean;
  contrast: boolean;
  largeText: boolean;
  theme: 'mint' | 'violet' | 'blue' | 'amber';
  position: 'top' | 'center' | 'bottom';
  duration: number;
  volume: number;
  hiddenGames: string[];
  hiddenKeys: GameId[];
  hiddenArt: string[];
  mutedToasts: GameId[];
  favorites: string[];
  localGames: GameId[];
  modeProfiles?: Partial<Record<GameId, { enabled?: boolean; last?: string }>>;
  customFiles: Partial<Record<GameId, string>>;
  libraryLayout: 'list' | 'grid';
  librarySort: 'recent' | 'title';
};
export type GameSource = 'steam' | 'local';
export type LibraryPlayStatus = 'idle' | 'opening' | 'running';
export type Store = 'steam' | 'epic' | 'gog';
export type PlayProgress = {
  game: GameId;
  phase: 'checking' | 'opening' | 'launcher' | 'loading' | 'connecting' | 'canceling';
  auto: boolean;
  source: GameSource;
};
export type UpdateState = {
  current: string;
  latest: string | null;
  status: string;
  description: string;
  offerId?: string;
  received?: number;
  total?: number;
  percent?: number;
  showError?: boolean;
};
export type BuildProfile = {
  steamBuild: string | null;
  resourceIds: string[] | null;
  sessionLink?: boolean;
};
export type GameInfo = {
  art?: { cover?: string; header?: string; hero?: string };
  installed: boolean;
  minutes: number | null;
  lastPlayed: number | null;
  compatible?: boolean | null;
  localCompatible?: boolean | null;
  profile?: BuildProfile;
  localProfile?: BuildProfile;
};
export type SteamEntry = GameInfo & {
  id: string;
  title: string;
  header?: string;
  cover?: string;
  hero?: string;
  initials?: string;
  genres?: string;
  source?: string;
};
export type LibraryInfo = { games: Partial<Record<GameId, GameInfo>>; extra: SteamEntry[] };
export type ModePreset = { game: GameId; name: string; values: Record<string, number> };
export type ModeLibrary = { presets: ModePreset[]; invalid: number };
export type ModeSource = 'active' | 'saved';
export interface HEXSHIFTBridge {
  modePresets: {
    list(game: GameId): Promise<ModeLibrary>;
    open(game: GameId, name: string): Promise<ModePreset>;
    importFile(game: GameId): Promise<ModePreset | null>;
    save(preset: ModePreset, source: ModeSource): Promise<ModePreset>;
    folder(game: GameId): Promise<void>;
  };
  libraryInfo(): Promise<LibraryInfo>;
  playExtra(id: string): Promise<LibraryPlayStatus>;
  extraStatus(id: string): Promise<LibraryPlayStatus>;
  play(game: GameId, source: GameSource, auto: boolean): Promise<'source' | void>;
  cancelPlay(): Promise<void>;
  playStatus(): Promise<PlayProgress | null>;
  openStore(game: string, store: Store): Promise<void>;
  getOptions(): Promise<DesktopOptions>;
  setOptions(delta: Partial<DesktopOptions>): Promise<DesktopOptions>;
  previewNotice(): Promise<void>;
  video?: { write(chunk: Uint8Array): Promise<void>; finish(): Promise<string | null> };
  dropGamePath(game: GameId, file: File): Promise<Snapshot>;
  updateStatus(): Promise<UpdateState>;
  checkUpdates(): Promise<UpdateState>;
  respondToUpdate(id: string, accept: boolean): Promise<UpdateState>;
  runGameTool(game: GameId, tool: 'leaders' | 'mods' | 'import-save'): Promise<void>;
  request(method: string, params?: Record<string, unknown>): Promise<any>;
  subscribe(listener: (event: HostEvent) => void): () => void;
  getAssets(): Promise<string>;
  pickGamePath(game: GameId): Promise<Snapshot | null>;
  windowAction(action: 'minimize' | 'maximize' | 'close' | 'quit'): Promise<void>;
}
declare global {
  interface Window {
    hexshift: HEXSHIFTBridge;
  }
}
