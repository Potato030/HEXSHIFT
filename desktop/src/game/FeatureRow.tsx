import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';
import type { Feature } from '../../shared/types';
import { boundedValue, formatValue, steppedValue } from './values';
import { definition } from '../catalog';
import type { Run } from '../controlModel';
export function FeatureRow({
  feature: f,
  connected,
  processId,
  country,
  working,
  run,
  onHotkey,
  onPin,
}: {
  feature: Feature;
  connected: boolean;
  processId: number;
  country: string;
  working: boolean;
  run: Run;
  onHotkey: (decrease: boolean) => void;
  onPin: (keyboard: boolean) => void;
}) {
  const [draft, setDraft] = useState(formatValue(f.value, f.step));
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const dirty = useRef(false);
  useEffect(() => {
    if (!editing) setDraft(formatValue(f.value, f.step));
  }, [f.value, f.step, editing]);
  const held = f.status === 'experimental-validation-hold';
  // Assisted features can be configured before the game handshake succeeds.
  const blocked = held && !definition(f.game).assistedLaunch;
  const unavailable = blocked || f.mode !== 'external';
  const playable = connected && !held && !unavailable && f.ready;
  const disabled = !playable || working;
  const canEditValue = !unavailable && (!working || (!connected && !f.enabled));
  const numeric = !['toggle', 'action'].includes(f.kind);
  const persistent = f.kind === 'toggle' || f.kind === 'modifier';
  const actionLabel = f.kind === 'action' && f.enabled ? '해제' : '적용';
  const changeValue = async (value: number) => {
    dirty.current = false;
    setInvalid(false);
    setDraft(formatValue(value, f.step));
    if (value === f.value) return true;
    const result = playable && f.kind === 'modifier' && f.enabled
      ? await run('setEnabled', {
          game: f.game, id: f.id, enabled: true, value, processId, country,
          targetIndex: f.targetIndex ?? 0,
        })
      : await run('setValue', { game: f.game, id: f.id, value });
    if (!result) setDraft(formatValue(f.value, f.step));
    return !!result;
  };
  const commit = async () => {
    const value = boundedValue(draft, f);
    if (value === null) {
      setInvalid(true);
      return false;
    }
    return changeValue(value);
  };
  const step = async (direction: number) => {
    const value = steppedValue(boundedValue(draft, f) ?? f.value, direction, f);
    await changeValue(value);
  };
  const apply = async () => {
    if (numeric && !(await commit())) return;
    await run('apply', { id: f.id });
  };
  const enable = async (enabled: boolean) => {
    if (enabled && numeric && !(await commit())) return;
    if (!enabled && numeric) {
      dirty.current = false;
      setInvalid(false);
      setDraft(formatValue(f.value, f.step));
    }
    await run('setEnabled', { id: f.id, enabled });
  };
  const hint = f.hint || f.label;
  const range = numeric ? `[${f.min} ~ ${f.max} / ${f.step}]` : undefined;
  const reason = !connected ? '게임 연결 필요'
    : !playable ? f.unavailableReason || '현재 사용 불가'
    : working ? '처리 중' : undefined;
  return (
    <div
      className={`feature-row ${f.enabled ? 'enabled' : ''} ${unavailable ? 'unavailable' : ''}`}
      data-feature={f.id}
    >
      <div className="feature-name">
        <Icon name="bolt" size={15} />
        <span data-tooltip={f.label} data-tooltip-clipped>{f.label}</span>
        {f.unitLabel && <small style={{ color: '#87bfb7', whiteSpace: 'nowrap' }}>{f.unitLabel}</small>}
        <button
          className={f.warning ? 'feature-info feature-warning' : 'feature-info'}
          aria-label={f.warning ? `${f.label} 설명 · ${f.warning}` : `${f.label} 설명`}
          aria-description={connected && !playable ? reason : undefined}
          data-tooltip={hint}
          data-tooltip-range={range}
          data-tooltip-warning={f.warning || undefined}
          data-tooltip-click
        >
          <Icon name="info" size={15} />
        </button>
      </div>
      {blocked || f.mode === 'pending' ? (
        <div className="feature-controls">
          <span className="pending-tag" data-tooltip={hint} data-tooltip-range={range}>
            {blocked ? '재검증 대기' : '미구현'}
          </span>
        </div>
      ) : (
        <div className="feature-controls">
          {!!f.targets?.length && (
            <select
              className="feature-target"
              aria-label={f.label + ' 대상'}
              data-tooltip={f.targets[f.targetIndex ?? 0]}
              value={f.targetIndex ?? 0}
              disabled={unavailable || working || (f.kind === 'modifier' && f.enabled)}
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
              data-tooltip={connected && f.current != null ? `현재 ${f.current}` : range}
            >
              <button
                aria-label={`${f.label} 감소`}
                disabled={!canEditValue}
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
                disabled={!canEditValue}
                onChange={(event) => {
                  dirty.current = true;
                  setDraft(event.target.value);
                  setInvalid(false);
                }}
                onFocus={() => setEditing(true)}
                onBlur={() => {
                  setEditing(false);
                  if (dirty.current && canEditValue) void commit();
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
                    dirty.current = false;
                    setDraft(formatValue(f.value, f.step));
                    setInvalid(false);
                    event.currentTarget.blur();
                  }
                }}
              />
              <button
                aria-label={`${f.label} 증가`}
                disabled={!canEditValue}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void step(1)}
              >
                +
              </button>
            </div>
          )}
          {!persistent && (
            <button
              className={`apply-button ${f.kind === 'action' ? 'text-apply' : ''}`}
              aria-label={`${f.label} ${actionLabel}`}
              data-tooltip={reason || actionLabel}
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void apply()}
            >
              {f.kind === 'action' ? actionLabel : <Icon name="check" size={14} />}
            </button>
          )}
          {persistent && (
            <div className="toggle-segment" aria-label={`${f.label} 상태`} data-tooltip={reason}>
              <button
                aria-pressed={!f.enabled}
                className={!f.enabled ? 'selected' : ''}
                disabled={
                  !playable ||
                  (!f.enabled && !(working && f.canStopBusy)) ||
                  (working && !f.canStopBusy)
                }
                onMouseDown={(event) => event.preventDefault()}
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
                    data-tooltip={`${action} 단축키 ${key ? '변경' : '지정'}`}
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
              data-tooltip={f.hotkey ? '단축키 변경' : undefined}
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
        data-tooltip={f.pinned ? '고정 해제' : '상단 고정'}
        aria-pressed={f.pinned}
        disabled={working}
        onClick={(event) => onPin(event.detail === 0)}
      >
        <Icon name="pin" size={15} />
      </button>
    </div>
  );
}
