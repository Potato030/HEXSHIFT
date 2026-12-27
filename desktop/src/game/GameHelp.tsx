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
            <li>플레이 → 세이브 불러오기</li>
            <li>일회성 기능은 값 입력 후 ✓</li>
            {!displayState?.buildProfile?.resourceIds?.length && (
              <li>지속 효과는 켜짐 / 꺼짐으로 전환</li>
            )}
          </ol>
        </Modal>
      )}
    </>
  );
}
