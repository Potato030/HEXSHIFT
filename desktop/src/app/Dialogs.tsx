import type { Workspace } from './useWorkspace';
import { Settings } from '../settings/Settings';
import { Modal } from '../ui/Modal';
import { HotkeyModal } from '../hotkeys/HotkeyModal';
import { SavedReview } from '../modes/SavedReview';
import { ToolDialogs } from '../game/ToolDialogs';
import { GameHelp } from '../game/GameHelp';
import { UpdateDialog } from '../updates/UpdateDialog';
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
    keyFeature,
    run,
    setKeyFeature,
  } = props;
  return (
    <>
      <ToolDialogs {...props} />
      <GameHelp {...props} />
      {section && controls && <Settings ctx={controls} section={section} close={() => setSection(null)} />}
      {review !== null && review === sessionId && displayState && (
        <Modal
          title={props.modePage === 'load' ? '모드 불러오기' : '모드 내보내기'}
          onClose={() => {
            if (!restoring) setReview(null);
          }}
        >
          <SavedReview key={props.modePage} {...props} state={displayState} close={() => setReview(null)} />
        </Modal>
      )}
      {keyFeature && <HotkeyModal {...keyFeature} run={run} onClose={() => setKeyFeature(null)} />}
      <UpdateDialog update={props.update} logo={props.asset('icons/hexshift.png')}
        check={props.checkUpdate} respond={props.respondToUpdate} />
    </>
  );
}
