import { useCallback, useEffect, useState } from 'react';
import type { Run } from '../controlModel';
import type { Feature } from '../../shared/types';
import { hotkeyFromEvent } from './bindings';
import { Modal } from '../ui/Modal';
export function HotkeyModal({
  feature, decrease, run, onClose,
}: { feature: Feature; decrease: boolean; run: Run; onClose: () => void }) {
  const binding = decrease ? feature.decreaseHotkey : feature.hotkey;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(0);
  const [heldMods, setHeldMods] = useState(0);
  const choices = [
    ['Shift', 4],
    ['Ctrl', 2],
    ['Alt', 1],
  ] as const;
  const save = useCallback(
    async (vk: number, mod: number) => {
      setSaving(true);
      const result = await run('setHotkey', { id: feature.id, vk, mod, ...(decrease && { decrease }) });
      if (result) onClose();
      else {
        setSaving(false);
        setError('단축키를 저장하지 못했습니다. 다른 조합을 선택해 주세요.');
      }
    },
    [feature.id, decrease, run, onClose]
  );
  useEffect(() => {
    let lastShiftUp = -Infinity;
    const mods = (e: KeyboardEvent) => (e.shiftKey ? 4 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 1 : 0);
    const release = (e: KeyboardEvent) => {
      if (e.key === 'Shift') lastShiftUp = e.timeStamp;
      setHeldMods(mods(e));
    };
    const reset = () => {
      setHeldMods(0);
      lastShiftUp = -Infinity;
    };
    const handle = (event: KeyboardEvent) => {
      if (
        event.key === 'Tab' ||
        (event.target instanceof HTMLButtonElement && ['Enter', ' '].includes(event.key))
      )
        return;
      setHeldMods(mods(event));
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || saving) return;
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'Delete' && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        void save(0, 0);
        return;
      }
      // Num Lock can synthesize Shift-up immediately before a keypad navigation key.
      const shiftedPad =
        (event.location === 3 || event.code.startsWith('Numpad')) &&
        !/^[0-9]$/.test(event.key) &&
        event.timeStamp - lastShiftUp < 35;
      const combo = hotkeyFromEvent(event, selected | (shiftedPad ? 4 : 0));
      if (combo) void save(combo.vk, combo.mod);
      else if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key))
        setError('문자·숫자 키에는 Ctrl, Alt 또는 Shift를 함께 사용하세요.');
    };
    document.addEventListener('keydown', handle, true);
    document.addEventListener('keyup', release, true);
    window.addEventListener('blur', reset);
    return () => {
      document.removeEventListener('keydown', handle, true);
      document.removeEventListener('keyup', release, true);
      window.removeEventListener('blur', reset);
    };
  }, [save, saving, onClose, selected]);
  return (
    <Modal title="단축키 지정" onClose={onClose}>
      <p className="modal-description">{feature.label}{feature.stepKeys && (decrease ? ' 감소' : ' 증가')}</p>
      <div className="key-capture">
        <strong>{saving ? '저장 중…' : '조합을 직접 누르거나 아래에서 선택하세요'}</strong>
        <div className="mod-choices" role="group" aria-label="보조키 복수 선택">
          {choices.map(([name, bit]) => (
            <button
              key={name}
              type="button"
              disabled={saving}
              aria-pressed={!!((selected | heldMods) & bit)}
              onClick={() => {
                setSelected((prev) => prev ^ bit);
                setError('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <span>현재 {binding?.label || '지정된 단축키 없음'}</span>
      </div>
      <div className="pad-choices" role="group" aria-label="숫자패드 선택 즉시 저장">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => (
          <button
            key={n}
            type="button"
            disabled={saving}
            onClick={() => void save(96 + n, selected | heldMods)}
          >
            Num {n}
          </button>
        ))}
      </div>
      {error && <p className="field-error">{error}</p>}
      <div className="key-instructions">
        <span>
          <kbd>Esc</kbd> 취소
        </span>
        <span>
          <kbd>Delete</kbd> 지정 해제
        </span>
      </div>
      <button
        className="secondary-button full-width"
        disabled={saving || !binding}
        onClick={() => void save(0, 0)}
      >
        단축키 해제
      </button>
    </Modal>
  );
}
