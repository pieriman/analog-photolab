/* =========================================================
   ICONS.TS — ANALOG LAB v5.0
   Icone SVG monocromatiche uniformi (stroke identico iOS/Android)
   ========================================================= */

export type IconName =
  | "star"
  | "starFilled"
  | "trash"
  | "rotateCcw"
  | "rotateCw"
  | "flash"
  | "volumeOn"
  | "volumeOff"
  | "settings"
  | "grid"
  | "arrowLeft"
  | "arrowRight"
  | "chevronLeft"
  | "chevronRight"
  | "share"
  | "save"
  | "close"
  | "check"
  | "film"
  | "camera"
  | "switchCam"
  | "image"
  | "fileText";

const ICON_PATHS: Record<IconName, string> = {
  star: `<polygon points="12 2.5 14.95 8.48 21.55 9.44 16.78 14.09 17.9 20.66 12 17.56 6.1 20.66 7.22 14.09 2.45 9.44 9.05 8.48 12 2.5" />`,
  starFilled: `<polygon points="12 2.5 14.95 8.48 21.55 9.44 16.78 14.09 17.9 20.66 12 17.56 6.1 20.66 7.22 14.09 2.45 9.44 9.05 8.48 12 2.5" fill="currentColor" />`,
  trash: `<path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" />`,
  rotateCcw: `<path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" />`,
  rotateCw: `<path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" />`,
  flash: `<polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2" />`,
  volumeOn: `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" />`,
  volumeOff: `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="22" y1="9" x2="16" y2="15" /><line x1="16" y1="9" x2="22" y2="15" />`,
  settings: `<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />`,
  grid: `<rect x="3" y="3" width="18" height="18" rx="2" /><line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="3" y1="15" x2="21" y2="15" />`,
  arrowLeft: `<line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />`,
  arrowRight: `<line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />`,
  chevronLeft: `<polyline points="15 18 9 12 15 6" />`,
  chevronRight: `<polyline points="9 18 15 12 9 6" />`,
  share: `<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" />`,
  save: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />`,
  close: `<line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />`,
  check: `<polyline points="20 6 9 17 4 12" />`,
  film: `<rect x="2" y="4" width="20" height="16" rx="2" /><line x1="7" y1="4" x2="7" y2="20" /><line x1="17" y1="4" x2="17" y2="20" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="2" y1="8" x2="7" y2="8" /><line x1="2" y1="16" x2="7" y2="16" /><line x1="17" y1="8" x2="22" y2="8" /><line x1="17" y1="16" x2="22" y2="16" />`,
  camera: `<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />`,
  switchCam: `<path d="M20 11a8 8 0 0 0-13.66-5.66L3 8" /><path d="M3 3v5h5" /><path d="M4 13a8 8 0 0 0 13.66 5.66L21 16" /><path d="M21 21v-5h-5" />`,
  image: `<rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />`,
  fileText: `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" />`
};

export function iconSvg(name: IconName, className = ""): string {
  const cls = className ? `al-icon ${className}` : "al-icon";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

export function setButtonIcon(el: HTMLElement | null, name: IconName, label?: string): void {
  if (!el) return;
  if (label !== undefined) {
    el.innerHTML = `${iconSvg(name)}<span>${escapeBasic(label)}</span>`;
  } else {
    el.innerHTML = iconSvg(name);
  }
}

export function setStarButtonState(el: HTMLElement | null, starred: boolean, label?: string): void {
  setButtonIcon(el, starred ? "starFilled" : "star", label);
}

function escapeBasic(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
