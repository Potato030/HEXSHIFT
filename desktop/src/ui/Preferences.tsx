import type { ReactNode } from 'react';
import { Icon, type IconName } from '../Icon';
export function SwitchRow({
  title,
  detail,
  value,
  on,
  disabled = false,
}: {
  title: string;
  detail?: string;
  value: boolean;
  on: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="pref-line">
      <div>
        <strong>{title}</strong>
        {detail && <p>{detail}</p>}
      </div>
      <button
        type="button"
        className="binary-choice"
        role="switch"
        aria-label={title}
        aria-checked={value}
        disabled={disabled}
        onClick={() => on(!value)}
      >
        <span>꺼짐</span>
        <span>켜짐</span>
      </button>
    </div>
  );
}

export function SettingLine({
  label,
  detail,
  children,
}: {
  label: string;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <div className="pref-line">
      <div>
        <strong>{label}</strong>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  );
}

export function MenuAction({
  icon,
  title,
  detail,
  on,
  disabled,
  arrow,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  on: () => void;
  disabled?: boolean;
  arrow?: boolean;
}) {
  return (
    <button type="button" role="menuitem" disabled={disabled} className="menu-action" onClick={on}>
      <Icon name={icon} size={17} />
      <span>
        {title}
        {detail && <small>{detail}</small>}
      </span>
      {arrow && <Icon name="arrow" size={14} />}
    </button>
  );
}
