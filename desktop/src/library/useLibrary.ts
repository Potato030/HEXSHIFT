import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopOptions, GameId, LibraryInfo, Snapshot } from '../../shared/types';
import { setMembership, type Change, type Report } from '../controlModel';
import type { Notify } from '../notifications/useNotifications';
import { buildLibrary, sidebarGroups, type LibraryGame } from '../libraryModel';
const bridge = window.hexshift;

export function useLibrary(
  game: GameId,
  options: DesktopOptions | null,
  change: Change,
  showNotice: Notify,
  report: Report
) {
  const [assets, setAssets] = useState('');
  const [library, setLibrary] = useState<LibraryInfo>({ games: {}, extra: [] });
  const [plainId, setPlainId] = useState<string | null>(null);
  const [plainBusy, setPlainBusy] = useState(false);
  const sidebarLibrary = useRef<HTMLDivElement>(null);

  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const token = ++revision.current;
    try {
      const next = await bridge.libraryInfo();
      if (token === revision.current) setLibrary(next);
    } catch (error) {
      report(error);
    }
  }, [report]);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void refresh();
    window.addEventListener('focus', refresh);
    bridge
      .getAssets()
      .then((value) => {
        if (active) setAssets(value);
      })
      .catch(report);

    return () => {
      active = false;
      revision.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, report]);
  const libraryItems = useMemo(() => buildLibrary(library, options, assets), [library, options, assets]);
  const plain = libraryItems.find((item) => item.id === plainId && !item.game);
  const currentGame = plain || libraryItems.find((item) => item.game === game)!;
  const { favorites, others } = useMemo(() => sidebarGroups(libraryItems, options), [libraryItems, options]);
  const launchPlain = async (item: LibraryGame) => {
    if (plainBusy) return;
    setPlainBusy(true);
    try {
      if (!item.installed) await bridge.openStore(item.id, 'steam');
      else {
        await bridge.playExtra(item.id);
        showNotice({
          heading: item.title,
          message:
            item.id === 'bsg_eft'
              ? 'Battlestate Games 런처에서 게임을 시작하세요.'
              : item.source + '에 실행을 요청했습니다. 치트는 미구현입니다.',
          error: false,
        });
      }
    } catch (e) {
      report(e);
    } finally {
      setPlainBusy(false);
    }
  };
  const star = (id: string) => {
    if (!options) return;
    if (!options.favorites.includes(id)) sidebarLibrary.current?.scrollTo(0, 0);
    change({
      favorites: setMembership(options.favorites, id),
      hiddenGames: options.hiddenGames.filter((value) => value !== id),
    });
  };

  const pickPath = async (
    setSnapshot: (snapshot: Snapshot) => void,
    reload: () => Promise<void>,
    file?: File
  ) => {
    try {
      const next = file ? await bridge.dropGamePath(game, file) : await bridge.pickGamePath(game);
      if (next) {
        setSnapshot(next);
        await reload();
        await refresh();
      }
    } catch (error) {
      report(error);
    }
  };
  const asset = (path: string) => (assets ? `${assets}${path}` : undefined);

  return {
    asset,
    info: library.games[game],
    libraryItems,
    plain,
    setPlainId,
    plainBusy,
    currentGame,
    sidebarLibrary,
    favorites,
    others,
    launchPlain,
    star,
    pickPath,
  };
}
