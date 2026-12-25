import { Modal } from '../ui/Modal';
import type { Workspace } from '../app/useWorkspace';
import { definition, isTrainer } from '../catalog';
type Props = Pick<Workspace, 'helpOpen' | 'game' | 'setHelpOpen' | 'displayState'>;
export function GameHelp({ helpOpen, game, setHelpOpen, displayState }: Props) {
  return (
    <>
      {helpOpen && definition(game).help && (
        <Modal title={definition(game).initials + ' 직접 연결'} onClose={() => setHelpOpen(false)}>
          <ol className="help-steps">
            {definition(game).help?.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Modal>
      )}
      {helpOpen && !isTrainer(game) && (
        <Modal title={definition(game).title} onClose={() => setHelpOpen(false)}>
          <p className="modal-description">치트 미구현</p>
        </Modal>
      )}
      {helpOpen && !definition(game).help && isTrainer(game) && (
        <Modal title="HEXSHIFT 사용법" onClose={() => setHelpOpen(false)}>
          <ol className="help-steps">
            <li>플레이를 누르고 저장한 게임을 불러오세요.</li>
            <li>값을 입력하고 ✓를 누르세요.</li>
            {displayState?.buildProfile?.resourceIds?.length ? (
              <li>사용 가능한 항목은 지원 기능 탭에서 확인하세요.</li>
            ) : (
              <li>지속 효과는 켜짐과 꺼짐으로 전환하세요.</li>
            )}
            <li>단축키 버튼을 누르고 원하는 키 조합을 입력하세요.</li>
            <li>게임만 실행하려면 플레이 옆 메뉴에서 모드 없이 실행을 선택하세요.</li>
          </ol>
        </Modal>
      )}
    </>
  );
}
