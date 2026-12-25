import { Modal } from '../ui/Modal';
import type { Workspace } from '../app/useWorkspace';
import { Icon } from '../Icon';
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
            <li>
              <strong>게임을 먼저 실행하세요.</strong>
              <p>
                플레이를 누르고 런처에서 싱글플레이 저장 게임을 불러오세요. 게임이 준비되면 자동으로
                연결합니다.
              </p>
            </li>
            <li>
              <strong>값을 선택하고 적용하세요.</strong>
              <p>− / + 또는 숫자 입력으로 변화량을 정하고 ✓를 누르면 한 번 적용합니다.</p>
            </li>
            {displayState?.buildProfile?.resourceIds?.length ? (
              <li>
                <strong>이 빌드에서 지원하는 기능을 확인하세요.</strong>
                <p>
                  지원 기능 탭에서 확인할 수 있습니다. 저장 게임을 백업하고 일시정지한 뒤 국가 코드를
                  확인하세요. 재검증 대기 중인 기능은 자동 복원하지 않습니다.
                </p>
              </li>
            ) : (
              <li>
                <strong>지속 효과는 켜짐 / 꺼짐으로 관리하세요.</strong>
                <p>
                  숫자를 수정한 뒤 ✓를 누르면 새 값으로 켭니다. 꺼짐을 누르면 지속 적용을 중지합니다. 모드
                  저장을 켜면 다음 연결에서 선택해 복원할 수 있습니다.
                </p>
              </li>
            )}
            <li>
              <strong>자주 쓰는 기능에 단축키를 지정하세요.</strong>
              <p>단축키 버튼을 누르고 원하는 키 조합을 입력하세요. 게임 창이 활성화된 동안만 동작합니다.</p>
            </li>
          </ol>
          <div className="inline-banner">
            <Icon name="info" size={16} />
            <span>게임만 실행하려면 플레이 옆의 화살표에서 모드 없이 실행을 선택하세요.</span>
          </div>
        </Modal>
      )}
    </>
  );
}
