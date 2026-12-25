import { Modal } from '../ui/Modal';
import type { Workspace } from '../app/useWorkspace';
const bridge = window.hexshift;
type Props = Pick<
  Workspace,
  'game' | 'leadersOpen' | 'setLeadersOpen' | 'leadersInstalled' | 'setLeadersInstalled' | 'report'
>;
export function ToolDialogs({
  game,
  leadersOpen,
  setLeadersOpen,
  leadersInstalled,
  setLeadersInstalled,
  report,
}: Props) {
  return (
    <>
      {leadersOpen && (
        <Modal title="지휘관 생성 모드" onClose={() => setLeadersOpen(false)}>
          <p className="modal-description">
            비철인 싱글플레이에서 국가 결정을 누를 때마다 한 명을 생성합니다. 능력치는 사격 / 충격 / 기동 /
            공성·봉쇄 순서입니다.
          </p>
          <ul className="help-steps">
            <li>장군 · 9999 / 9999 / 9999 / 9999</li>
            <li>제독 · 9999 / 9999 / 9999 / 30</li>
          </ul>
          <p className="modal-description">
            설치 후 런처의 플레이세트에서 HEXSHIFT Leaders를 활성화하고 게임을 다시 시작하세요. 결정 탭의
            HEXSHIFT | Recruit General 또는 HEXSHIFT | Recruit Admiral을 선택하세요. 게임에서 큰 수치가 제한될
            수 있습니다.
          </p>
          <div className="eu4-confirm-actions">
            <button onClick={() => setLeadersOpen(false)}>닫기</button>
            <button
              className="connect-button"
              disabled={leadersInstalled}
              onClick={() =>
                void bridge
                  .runGameTool(game, 'leaders')
                  .then(() => setLeadersInstalled(true))
                  .catch(report)
              }
            >
              {leadersInstalled ? '설치 완료' : '모드 설치'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
