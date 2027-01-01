import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultGame } from '../catalog';
import { previewBuild, type View, type Feature, type GameId } from '../model';
import { setMembership, type Context, type Section } from '../controlModel';
import type { LibraryGame } from '../libraryModel';
import { useEngine } from '../engine/useEngine';
import { useGameTool } from '../game/useGameTool';
import { useLibrary } from '../library/useLibrary';
import { useSavedModes } from '../modes/useSavedModes';
import { useNotifications } from '../notifications/useNotifications';
import { usePlay } from '../play/usePlay';
import { useRecording } from '../recording/useRecording';
import { useSessions } from '../sessions/useSessions';
import { usePreferences } from '../settings/usePreferences';
import { useUpdates } from '../updates/useUpdates';

const bridge = window.hexshift;
export type Workspace = ReturnType<typeof useWorkspace>;

export function useWorkspace() {
  const [view, setView] = useState<View>('custom');
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<Section | null>(null);
  const settingsOpen = section !== null;
  const [helpOpen, setHelpOpen] = useState(false);
  const [keyFeature, setKeyFeature] = useState<{ feature: Feature; decrease: boolean } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  const notifications = useNotifications();
  const { showNotice, report, events, clearEvents } = notifications;
  const { snapshot, setSnapshot, run, startupError, retry, busy } = useEngine(showNotice, report);
  const game = snapshot?.game || defaultGame;
  const video = useRecording(showNotice, report);
  const { options, change, reload } = usePreferences(report, setView);
  const readOnly = !!(options?.settingsReadOnly || snapshot?.settingsReadOnly);
  const warning = [options?.settingsWarning, snapshot?.settingsWarning].filter(Boolean).join(' ');
  const wasReadOnly = useRef(false);
  useEffect(() => {
    if (warning || wasReadOnly.current)
      showNotice({
        heading: '설정',
        message: warning || '설정 다시 불러오기 완료',
        error: readOnly,
      });
    wasReadOnly.current = readOnly;
  }, [readOnly, warning, showNotice]);
  const { update, check, respond } = useUpdates(report);
  const library = useLibrary(game, options, change, report);
  const { currentGame, plain, info, setPlainId, star, pickPath } = library;
  const tools = useGameTool(game, !!plain, report);
  const { leadersOpen, setLeadersOpen } = tools;
  const incompatible = !!currentGame.incompatible;
  const playback = usePlay({ game, snapshot, options, info, incompatible, run, report, open: setSection });
  const { progress, source, play, endPlay, connect, opening } = playback;
  const displayState = useMemo(
    () => previewBuild(snapshot, currentGame.profile),
    [snapshot, currentGame.profile]
  );
  const searchGames = view === 'library' || !!plain;
  const searchLabel = searchGames ? '게임 검색' : '기능 검색';

  const modes = useSavedModes(
    displayState,
    game,
    busy,
    !options || settingsOpen || !!keyFeature || leadersOpen || helpOpen,
    run,
    showNotice,
    options,
    change
  );
  const { sessionId, working, restoring, review, setReview } = modes;
  const { sessions, clearSessions } = useSessions(game, sessionId);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !keyFeature && !restoring) {
        if (review !== null) {
          setReview(null);
          return;
        }
        setSection(null);
        setHelpOpen(false);
        setLeadersOpen(false);
      }
      if (
        !keyFeature &&
        !settingsOpen &&
        review === null &&
        !helpOpen &&
        !leadersOpen &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'f'
      ) {
        event.preventDefault();
        (document.querySelector<HTMLInputElement>('.library-search input') || searchRef.current)?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [
    keyFeature,
    settingsOpen,
    review,
    helpOpen,
    leadersOpen,
    restoring,
  ]);
  const navigate = (next: View) => {
    setView(next);
    setSearch('');
    scrollRef.current?.scrollTo(0, 0);
  };
  // The title bar stays accessible above settings and game dialogs.
  // Returning to the library changes only the view, never the active session.
  function backAction() {
    if (keyFeature) return { label: '단축키 지정 닫기', go: () => setKeyFeature(null) };
    if (review !== null && review === sessionId)
      return { label: '저장한 모드 닫기', go: () => setReview(null) };
    if (settingsOpen) return { label: '설정 닫기', go: () => setSection(null) };
    if (helpOpen) return { label: '도움말 닫기', go: () => setHelpOpen(false) };
    if (leadersOpen) return { label: '지휘관 생성 모드 닫기', go: () => setLeadersOpen(false) };
    if (view === 'library') return { label: '맞춤설정으로 돌아가기', go: () => navigate('custom') };
    return { label: '라이브러리로 돌아가기', go: () => navigate('library') };
  }
  const selectGame = async (next: GameId) => {
    if (next !== game && !(await run('selectGame', { game: next }))) return;
    setPlainId(null);
    navigate('custom');
    setCollapsed(new Set());
    setReview(null);
  };
  const openGame = async (item: LibraryGame) => {
    if (item.id === currentGame.id) {
      if (view === 'library') navigate('custom');
      return;
    }
    if (progress) await bridge.cancelPlay();
    if (item.game) {
      await selectGame(item.game);
      return;
    }
    if ((snapshot?.connected || snapshot?.resuming || snapshot?.scanning) && !(await run('disconnect'))) return;
    setPlainId(item.id);
    navigate('custom');
    setReview(null);
  };

  const controls: Context | null = options
    ? {
        state: displayState,
        game,
        working: working || opening || !!progress,
        options,
        update,
        run,
        change,
        report,
        connect,
        pick: (file) => void pickPath(setSnapshot, reload, file),
        source,
        progress,
        play,
        endPlay,
        plain,
        incompatible,
        selectSource: (next) =>
          change({
            localGames:
              next === 'local'
                ? Array.from(new Set([...options.localGames, game]))
                : options.localGames.filter((id) => id !== game),
          }),
        check,
        open: setSection,
        toggleList: (name) => {
          if (name === 'favorites') {
            star(currentGame.id);
            return;
          }
          if (name === 'hiddenGames' || name === 'hiddenArt')
            change({ [name]: setMembership(options[name], currentGame.id) });
          else change({ [name]: setMembership(options[name], game) });
        },

        gameTool: tools.gameTool,
        help: () => setHelpOpen(true),
        info: info || null,
        events,
        sessions,
        clearEvents,
        clearSessions,
      }
    : null;
  return {
    ...playback,
    ...tools,
    ...library,
    ...modes,
    controls,
    notice: notifications.notice,
    setNotice: notifications.setNotice,
    events,
    report,
    video,
    game,
    snapshot,
    displayState,
    run,
    retry,
    startupError,
    change,
    options,
    update,
    checkUpdate: check,
    respondToUpdate: respond,
    view,
    setView,
    search,
    setSearch,
    searchLabel,
    searchRef,
    scrollRef,
    navigate,
    back: backAction(),
    openGame,
    section,
    setSection,
    settingsOpen,
    helpOpen,
    setHelpOpen,
    keyFeature,
    setKeyFeature,
    collapsed,
    setCollapsed,
  };
}
