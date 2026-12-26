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
          <p className="modal-description">사격 / 충격 / 기동 / 공성·봉쇄</p>
          <ul className="help-steps">
            <li>장군 · 9999 / 9999 / 9999 / 9999</li>
            <li>제독 · 9999 / 9999 / 9999 / 30</li>
          </ul>
          <p className="modal-description">
            런처에서 HEXSHIFT Leaders를 켜고 게임을 다시 시작하세요. 결정 탭에서 장군이나 제독을 모집할 수
            있습니다.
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
