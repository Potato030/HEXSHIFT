import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import type { Feature } from '../../shared/types';
import { boundedValue, formatValue, steppedValue } from './values';
import { definition } from '../catalog';
import type { Run } from '../controlModel';
export function FeatureRow({
  feature: f,
  connected,
  working,
  run,
  onHotkey,
  onPin,
}: {
  feature: Feature;
  connected: boolean;
  working: boolean;
  run: Run;
  onHotkey: (decrease: boolean) => void;
  onPin: (keyboard: boolean) => void;
}) {
  const [draft, setDraft] = useState(formatValue(f.value, f.step));
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(formatValue(f.value, f.step));
  }, [f.value, f.step, editing]);
  const held = f.status === 'experimental-validation-hold';
  const unavailable = held || f.mode === 'pending' || f.mode === 'internal';
  const disabled = unavailable || !f.ready || working;
  const numeric = !['toggle', 'action'].includes(f.kind);
  const actionLabel = f.kind === 'action' && f.enabled ? '해제' : '적용';
  const commit = async () => {
    const value = boundedValue(draft, f);
    if (value === null) {
      setInvalid(true);
      return false;
    }
    setInvalid(false);
    setDraft(formatValue(value, f.step));
    if (value === f.value) return true;
    return !!(await run('setValue', { id: f.id, value }));
  };
  const step = async (direction: number) => {
    const value = steppedValue(boundedValue(draft, f) ?? f.value, direction, f);
    setDraft(formatValue(value, f.step));
    setInvalid(false);
    await run('setValue', { id: f.id, value });
  };
  const apply = async () => {
    if (numeric && !(await commit())) return;
    await run(
      f.kind === 'modifier' ? 'setEnabled' : 'apply',
      f.kind === 'modifier' ? { id: f.id, enabled: true } : { id: f.id }
    );
  };
  const enable = async (enabled: boolean) => {
    if (enabled && numeric && !(await commit())) return;
    await run('setEnabled', { id: f.id, enabled });
  };
  const hint =
    `${f.hint || ''}${numeric ? `\n범위 ${f.min} ~ ${f.max} · ${f.step} 단위` : ''}${f.current != null ? `\n현재 값: ${f.current}` : ''}`.trim();
  return (
    <div
      className={`feature-row ${f.enabled ? 'enabled' : ''} ${unavailable ? 'unavailable' : ''}`}
      data-feature={f.id}
    >
      <div className="feature-name">
        <Icon name="bolt" size={15} />
        {f.warning ? (
          <span className="feature-caption">
            <span>{f.label}</span>
            <small className="feature-warning">[{f.warning}]</small>
          </span>
        ) : <span>{f.label}</span>}
        {f.unitLabel && <small style={{ color: '#87bfb7', whiteSpace: 'nowrap' }}>{f.unitLabel}</small>}
        <button
          className="feature-info"
          aria-label={`${f.label} 설명`}
          title={hint || '게임을 먼저 연결해 주세요.'}
        >
          <Icon name="info" size={14} />
        </button>
      </div>
      {held || f.mode === 'pending' ? (
        <div className="feature-controls">
          <span className="pending-tag" title={hint}>
            {held ? (definition(f.game).assistedLaunch ? (connected ? '미연결' : '연결 대기') : '재검증 대기') : '미구현'}
          </span>
        </div>
      ) : (
        <div className="feature-controls">
          {!!f.targets?.length && (
            <select
              className="feature-target"
              aria-label={f.label + ' 대상'}
              title={f.targets[f.targetIndex ?? 0]}
              value={f.targetIndex ?? 0}
              disabled={disabled || (f.kind === 'modifier' && f.enabled)}
              onChange={(event) => void run('setTarget', {
                game: f.game, id: f.id, index: Number(event.currentTarget.value)
              })}
            >
              {f.targets.map((label, i) => <option key={label} value={i}>{label}</option>)}
            </select>
          )}
          {numeric && (
            <div
              className={`step-input ${invalid ? 'invalid' : ''}`}
              title={`${f.min} ~ ${f.max} · ${f.step} 단위`}
            >
              <button
                aria-label={`${f.label} 감소`}
                disabled={unavailable || working}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void step(-1)}
              >
                −
              </button>
              <input
                aria-label={`${f.label} 적용값`}
                aria-invalid={invalid}
                inputMode="decimal"
                value={draft}
                disabled={unavailable || working}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setInvalid(false);
                }}
                onFocus={() => setEditing(true)}
                onBlur={() => {
                  setEditing(false);
                  void commit();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void commit();
                  }
                  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    void step(event.key === 'ArrowUp' ? 1 : -1);
                  }
                  if (event.key === 'Escape') {
                    setDraft(formatValue(f.value, f.step));
                    setInvalid(false);
                    event.currentTarget.blur();
                  }
                }}
              />
              <button
                aria-label={`${f.label} 증가`}
                disabled={unavailable || working}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void step(1)}
              >
                +
              </button>
            </div>
          )}
          {f.kind !== 'toggle' && (
            <button
              className={`apply-button ${f.kind === 'action' ? 'text-apply' : ''}`}
              aria-label={`${f.label} ${actionLabel}`}
              title={
                disabled
                  ? f.ready
                    ? '요청 처리 중'
                    : '게임 연결 후 적용할 수 있습니다'
                  : f.kind === 'action' ? `${f.label} ${actionLabel}` : '현재 선택한 값 적용'
              }
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void apply()}
            >
              {f.kind === 'action' ? actionLabel : <Icon name="check" size={14} />}
            </button>
          )}
          {(f.kind === 'toggle' || f.kind === 'modifier') && (
            <div className="toggle-segment" aria-label={`${f.label} 상태`}>
              <button
                aria-pressed={!f.enabled}
                className={!f.enabled ? 'selected' : ''}
                disabled={
                  unavailable ||
                  !f.ready ||
                  (!f.enabled && !(working && f.canStopBusy)) ||
                  (working && !f.canStopBusy)
                }
                onClick={() => void enable(false)}
              >
                꺼짐
              </button>
              <button
                aria-pressed={f.enabled}
                className={f.enabled ? 'selected on' : ''}
                disabled={disabled || f.enabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void enable(true)}
              >
                켜짐
              </button>
            </div>
          )}
          {f.stepKeys ? (
            <div className="step-keys">
              {[f.hotkey, f.decreaseHotkey].map((key, index) => {
                const action = index ? '감소' : '증가';
                return (
                  <button
                    key={action}
                    className={`hotkey-button ${key ? 'assigned' : ''}`}
                    aria-label={`${f.label} ${action} 단축키 ${key?.label || '지정'}`}
                    title={`${action} 단축키 변경`}
                    disabled={unavailable || working}
                    onClick={() => onHotkey(index === 1)}
                  >
                    <span aria-hidden="true">{index ? '↓' : '↑'}</span>
                    {key?.label || '단축키 지정'}
                  </button>
                );
              })}
            </div>
          ) : (
            <button
              className={`hotkey-button ${f.hotkey ? 'assigned' : ''}`}
              title={
                !definition(f.game).repeat
                  ? '클릭하여 단축키 변경 · 한 번 누를 때마다 수치 1회 적용'
                  : `클릭하여 단축키 변경 · ${f.kind === 'number' || f.kind === 'action' ? '꾹 누르면 0.4초 후부터 0.2초 간격으로 반복 적용. 키를 놓으면 추가 반복 중지.' : '한 번 누를 때마다 켜짐 / 꺼짐 전환.'}`
              }
              disabled={unavailable || working}
              onClick={() => onHotkey(false)}
            >
              {unavailable
                ? f.mode === 'internal'
                  ? '게임 내부'
                  : '연결 준비 중'
                : f.hotkey?.label || '단축키 지정'}
            </button>
          )}
        </div>
      )}
      <button
        className={`pin-button ${f.pinned ? 'pinned' : ''}`}
        aria-label={`${f.label} ${f.pinned ? '고정 해제' : '고정'}`}
        aria-pressed={f.pinned}
        disabled={working}
        onClick={(event) => onPin(event.detail === 0)}
      >
        <Icon name="pin" size={15} />
      </button>
    </div>
  );
}
