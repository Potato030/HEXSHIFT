import type { ReactNode } from 'react';
export type IconName = 'search' | 'back' | 'sliders' | 'pin' | 'grid' | 'settings' | 'folder' | 'play' | 'chevron' | 'bolt' | 'info' | 'check' | 'close' | 'keyboard' | 'link' | 'sound' | 'help' | 'bell' | 'clock' | 'user' | 'eye' | 'screen' | 'update' | 'exit' | 'arrow' | 'book' | 'reset' | 'access' | 'download' | 'upload' | 'file' | 'star' | 'more' | 'gamepad' | 'external' | 'stop' | 'plus';
// A solid hub and eight separated teeth stay legible at toolbar sizes.
const settingsGear = (
  <g data-icon="settings" fill="currentColor" stroke="none">
    <path fillRule="evenodd" d="M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Z" />
    {[0,45,90,135,180,225,270,315].map(angle => (
      <path key={angle} transform={'rotate('+angle+' 12 12)'}
        d="M9.7 5.6 10.25 1.8Q10.34 1.2 11 1.2H13Q13.66 1.2 13.75 1.8L14.3 5.6Z" />
    ))}
  </g>
);

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    star: <path strokeWidth="1.9" d="m12 3 3.2 5.6 6.3 1.1-4.4 4.7.8 6.3-5.9-2.8-5.9 2.8.8-6.3-4.4-4.7 6.3-1.1Z"/>,
    more: <g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></g>,
    gamepad: <><path d="M7 6h10q3 0 4 6l1 5a2 2 0 0 1-3 2l-4-4H9l-4 4a2 2 0 0 1-3-2l1-5q1-6 4-6Z"/><path d="M5 11h5m-2.5-2.5v5M15 12h.1M18 10h.1"/></>,
    external: <path d="M6 18 18 6M7 6h11v11" strokeWidth="2.2"/>,
    stop: <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>,
    plus: <path d="M4 12h16M12 4v16" strokeWidth="2.3"/>,
    help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17v.2"/></>,
    clock: <><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M3 6l3-3m12 0 3 3"/></>,
    bell: <path d="M5 16h14l-1.6-2.4V10a5.4 5.4 0 0 0-10.8 0v3.6L5 16Zm5 3c1.2 2 2.8 2 4 0M12 3v1"/>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 6 0 0 1 16 0v1"/></>,
    eye: <><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    screen: <><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
    update: <path d="M20 11A8 8 0 0 0 5 8m0-5v5h5M4 13a8 8 0 0 0 15 3m0 5v-5h-5"/>,
    exit: <path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/>,
    arrow: <path d="m9 5 7 7-7 7"/>,
    book: <><path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 18q0-2 2-2h13M9 8h6m-6 4h4"/></>,
    reset: <path d="M3 3v6h6M4 9a8.5 8.5 0 1 1 .5 8"/>,
    access: <><circle cx="12" cy="4" r="2"/><path d="M3 8q9 3 18 0M12 10v4m-5 7 5-7 5 7"/></>,
    download: <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>,
    upload: <path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/>,
    file: <path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4"/>,
    search: <><circle cx="10" cy="10" r="6.5" /><path d="m15 15 5 5" /></>,
    back: <path d="m14 5-7 7 7 7M7 12h14" />,
    sliders: <><path d="M5 3v4m0 4v10M12 3v10m0 4v4M19 3v3m0 4v11" /><path d="M2 7h6M9 13h6M16 6h6" /></>,
    pin: <path d="m9 3 6 0-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z" />,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    settings: settingsGear,
    folder: <path d="M3 6h7l2 2h9v12H3zM3 6V4h7l2 2h9v2" />,
    play: <path d="m8 4 12 8-12 8z" />,
    chevron: <path d="m6 9 6 6 6-6" />,
    bolt: <path d="m13 2-8 12h6l-1 8 9-13h-7z" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7v1" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    keyboard: <><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M5 9h1m3 0h1m3 0h1m3 0h2M5 12h1m3 0h1m3 0h1m3 0h2M7 16h10" /></>,
    link: <><path d="m9 15 6-6m-7 4-2 2a4 4 0 0 0 6 6l3-3m1-7 2-2a4 4 0 0 0-6-6L9 6" /></>,
    sound: <><path d="M3 9h4l5-5v16l-5-5H3zM16 8q5 4 0 8M19 5q8 7 0 14" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
