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
        <Modal title="싱글플레이 자동 연결" onClose={cancelPlay}>
          <p className="modal-description">
            이번 게임을 {definition(game).confirmSolo ? '비철인 ' : ''}오프라인 싱글플레이로 진행하시나요?
            확인하면 게임에서 국가를 불러올 때 자동으로 연결합니다.
          </p>
          <label className="remember-solo">
            <input
              type="checkbox"
              checked={rememberSolo}
              onChange={(e) => setRememberSolo(e.target.checked)}
            />
            이 게임은 다음에도 싱글플레이로만 사용합니다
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
              싱글플레이 확인
            </button>
          </div>
        </Modal>
      )}
      {confirmDirect && definition(game).confirmSolo && snapshot && (
        <Modal title={definition(game).initials + ' 싱글플레이 확인'} onClose={() => setConfirmDirect(false)}>
          <p className="modal-description">
            현재 비철인 오프라인 싱글플레이 게임을 불러오셨나요? 철인 모드나 멀티플레이에서는 연결하지 마세요.
          </p>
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
              싱글플레이 확인 후 연결
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
