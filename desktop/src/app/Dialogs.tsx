import type { Workspace } from './useWorkspace';
import { Settings } from '../settings/Settings';
import { Modal } from '../ui/Modal';
import { HotkeyModal } from '../hotkeys/HotkeyModal';
import { SavedReview } from '../modes/SavedReview';
import { ConfirmPlay } from '../play/ConfirmPlay';
import { ToolDialogs } from '../game/ToolDialogs';
import { GameHelp } from '../game/GameHelp';
export function Dialogs(props: Workspace) {
  const {
    section,
    controls,
    setSection,
    review,
    sessionId,
    displayState,
    restoring,
    setReview,
    working,
    restore,
    keyFeature,
    run,
    setKeyFeature,
  } = props;
  return (
    <>
      <ToolDialogs {...props} />
      <ConfirmPlay {...props} />
      <GameHelp {...props} />
      {section && controls && <Settings ctx={controls} section={section} close={() => setSection(null)} />}
      {review !== null && review === sessionId && displayState && (
        <Modal
          title="저장한 모드"
          onClose={() => {
            if (!restoring) setReview(null);
          }}
        >
          <SavedReview
            state={displayState}
            working={working}
            restoring={restoring}
            close={() => setReview(null)}
            restore={restore}
          />
        </Modal>
      )}
      {keyFeature && <HotkeyModal feature={keyFeature} run={run} onClose={() => setKeyFeature(null)} />}
    </>
  );
}
