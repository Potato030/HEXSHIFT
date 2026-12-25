import { useEffect, useState } from 'react';
import type {
  GameId,
  Snapshot,
  DesktopOptions,
  GameInfo,
  PlayProgress,
  GameSource,
} from '../../shared/types';
import type { Run, Report, Section } from '../controlModel';
import { definition, isTrainer } from '../catalog';
const bridge = window.hexshift;

type PlayInput = {
  game: GameId;
  snapshot: Snapshot | null;
  options: DesktopOptions | null;
  info?: GameInfo;
  incompatible: boolean;
  run: Run;
  report: Report;
  open: (section: Section) => void;
};
export function usePlay({ game, snapshot, options, info, incompatible, run, report, open }: PlayInput) {
  const [playState, setPlayState] = useState<PlayProgress | null>(null);
  const [playConfirm, setPlayConfirm] = useState(false);
  const [rememberSolo, setRememberSolo] = useState(false);

  const [confirmDirect, setConfirmDirect] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let active = true,
      hasEvent = false;
    const update = (value: PlayProgress | null) => {
      setPlayState(value);
      setPlayConfirm(value?.phase === 'confirm');
    };
    const unsubscribe = bridge.subscribe((event) => {
      if (event.event === 'play') {
        hasEvent = true;
        update(event.data);
      }
    });
    bridge
      .playStatus()
      .then((v) => {
        if (active && !hasEvent) update(v);
      })
      .catch(report);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [report]);
  const progress = playState?.game === game ? playState : null;
  const source: GameSource =
    options?.customFiles[game] && (options.localGames.includes(game) || !info?.installed) ? 'local' : 'steam';
  const canLaunch = source === 'local' || !!info?.installed;
  const connect = () => {
    if (!snapshot) return;
    if (snapshot.connected || snapshot.scanning) void run('disconnect');
    else if (definition(game).confirmSolo && !snapshot.offline) setConfirmDirect(true);
    else void run('connect', { offline: snapshot.offline });
  };
  const [opening, setOpening] = useState(false);
  const cancelPlay = () => {
    setPlayConfirm(false);
    void bridge.cancelPlay().catch(report);
  };
  const play = async (auto = true) => {
    if (progress) {
      cancelPlay();
      return;
    }
    if (!snapshot || opening) return;
    if (snapshot.connected || snapshot.scanning) {
      connect();
      return;
    }
    if (!snapshot.processRunning && !canLaunch) {
      if (info) void bridge.openStore(game, 'steam').catch(report);
      else open('game');
      return;
    }
    setOpening(true);
    try {
      if (incompatible || !isTrainer(game)) auto = false;
      if (auto && !snapshot.offline) {
        if (options?.rememberSolo.includes(game)) {
          if (!(await run('setPreferences', { offline: true }))) return;
        } else setRememberSolo(false);
      }
      await bridge.play(game, source, auto);
    } catch (e) {
      setPlayConfirm(false);
      report(e);
    } finally {
      setOpening(false);
    }
  };

  return {
    progress,
    source,
    canLaunch,
    connect,
    play,
    cancelPlay,
    opening,
    playConfirm,
    setPlayConfirm,
    rememberSolo,
    setRememberSolo,
    confirmDirect,
    setConfirmDirect,
  };
}
