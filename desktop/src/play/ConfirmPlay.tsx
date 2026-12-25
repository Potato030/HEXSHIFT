import { Modal } from '../ui/Modal';
import type { Workspace } from '../app/useWorkspace';
import { definition } from '../catalog';
type Props = Pick<
  Workspace,
  | 'playConfirm'
  | 'setPlayConfirm'
  | 'snapshot'
  | 'cancelPlay'
  | 'game'
  | 'rememberSolo'
  | 'setRememberSolo'
  | 'run'
  | 'options'
  | 'change'
  | 'confirmDirect'
  | 'setConfirmDirect'
  | 'working'
>;
export function ConfirmPlay({
  playConfirm,
  setPlayConfirm,
  snapshot,
  cancelPlay,
  game,
  rememberSolo,
  setRememberSolo,
  run,
  options,
  change,
  confirmDirect,
  setConfirmDirect,
  working,
}: Props) {
  return (
    <>
      {playConfirm && snapshot && !snapshot.offline && (
        <Modal title="싱글플레이 확인" onClose={cancelPlay}>
          <label className="remember-solo">
            <input
              type="checkbox"
              checked={rememberSolo}
              onChange={(e) => setRememberSolo(e.target.checked)}
            />
            이 게임에서 선택 기억
          </label>
          <div className="eu4-confirm-actions">
            <button onClick={cancelPlay}>게임만 실행</button>
            <button
              className="connect-button"
              onClick={async () => {
                if (await run('setPreferences', { offline: true })) {
                  if (rememberSolo && options)
                    change({ rememberSolo: Array.from(new Set([...options.rememberSolo, game])) });
                  setPlayConfirm(false);
                }
              }}
            >
              자동 연결
            </button>
          </div>
        </Modal>
      )}
      {confirmDirect && definition(game).confirmSolo && snapshot && (
        <Modal title={definition(game).initials + ' 싱글플레이 확인'} onClose={() => setConfirmDirect(false)}>
          <div className="eu4-confirm-actions">
            <button onClick={() => setConfirmDirect(false)}>취소</button>
            <button
              className="connect-button"
              disabled={working}
              onClick={() => {
                setConfirmDirect(false);
                void run('connect', { offline: true });
              }}
            >
              연결
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
