import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopOptions, GameId, LibraryInfo, LibraryPlayStatus, Snapshot } from '../../shared/types';
import { setMembership, type Change, type Report } from '../controlModel';
import { buildLibrary, sidebarGroups, type LibraryGame } from '../libraryModel';
const bridge = window.hexshift;

export function useLibrary(
  game: GameId,
  options: DesktopOptions | null,
  change: Change,
  report: Report
) {
  const [assets, setAssets] = useState('');
  const [library, setLibrary] = useState<LibraryInfo>({ games: {}, extra: [] });
  const [plainId, setPlainId] = useState<string | null>(null);
  const [plainBusy, setPlainBusy] = useState(false);
  const [extra, setExtra] = useState<{ id: string; status: LibraryPlayStatus } | null>(null);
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
  const selectedId = plain?.installed ? plain.id : null;
  const plainStatus = selectedId && extra?.id === selectedId ? extra.status : 'idle';
  useEffect(() => {
    if (!bridge || !selectedId || plainBusy) return;
    let active = true;
    let checking = false;
    let timer: number | undefined;
    const refreshStatus = async () => {
      if (!active || checking) return;
      window.clearTimeout(timer);
      checking = true;
      let status: LibraryPlayStatus = 'idle';
      try {
        status = await bridge.extraStatus(selectedId);
      } catch {
        // The explicit Play action reports any detection failure.
      } finally {
        checking = false;
      }
      if (!active) return;
      setExtra({ id: selectedId, status });
      if (status !== 'idle')
        timer = window.setTimeout(refreshStatus, status === 'opening' ? 1000 : 4000);
    };
    void refreshStatus();
    window.addEventListener('focus', refreshStatus);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshStatus);
    };
  }, [selectedId, plainBusy]);
  const currentGame = plain || libraryItems.find((item) => item.game === game)!;
  const { favorites, others } = useMemo(() => sidebarGroups(libraryItems, options), [libraryItems, options]);
  const launchPlain = async (item: LibraryGame) => {
    if (plainBusy || plainStatus !== 'idle') return;
    setPlainBusy(true);
    try {
      if (!item.installed) await bridge.openStore(item.id, 'steam');
      else {
        const status = await bridge.playExtra(item.id);
        setExtra({ id: item.id, status });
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
    plainStatus,
    currentGame,
    sidebarLibrary,
    favorites,
    others,
    launchPlain,
    star,
    pickPath,
  };
}
