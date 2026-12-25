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
import { isTrainer } from '../catalog';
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
  useEffect(() => {
    if (!bridge) return;
    let active = true,
      hasEvent = false;
    const unsubscribe = bridge.subscribe((event) => {
      if (event.event === 'play') {
        hasEvent = true;
        setPlayState(event.data);
      }
    });
    bridge
      .playStatus()
      .then((v) => {
        if (active && !hasEvent) setPlayState(v);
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
    if (!snapshot || snapshot.connected || snapshot.scanning || progress) return;
    void run('connect', { offline: true });
  };
  const [opening, setOpening] = useState(false);
  const endPlay = () => {
    if (progress) void bridge.cancelPlay().catch(report);
    else if (snapshot?.connected || snapshot?.scanning) void run('disconnect');
  };
  const play = async (auto = true, onMissingSource = () => open('game')) => {
    if (!snapshot || opening || progress || snapshot.connected || snapshot.scanning) return;
    setOpening(true);
    try {
      if (incompatible || !isTrainer(game)) auto = false;
      if ((await bridge.play(game, source, auto)) === 'source') onMissingSource();
    } catch (e) {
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
    endPlay,
    opening,
  };
}
