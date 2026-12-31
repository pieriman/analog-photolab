/* =========================================================
   UI.TS — ANALOG LAB v5.0
   Toast non bloccanti, dialog di conferma in-app,
   overlay di progresso e helper accessibilità
   ========================================================= */

export type ToastTone = "info" | "ok" | "warn" | "error";

export interface ToastOptions {
  tone?: ToastTone;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

let toastContainer: HTMLElement | null = null;
let confirmOverlay: HTMLElement | null = null;
let busyOverlay: HTMLElement | null = null;

function ensureToastContainer(): HTMLElement {
  if (toastContainer && document.body.contains(toastContainer)) return toastContainer;
  const el = document.createElement("div");
  el.className = "analog-toast-container";
  el.setAttribute("aria-live", "polite");
  el.setAttribute("role", "status");
  document.body.appendChild(el);
  toastContainer = el;
  return el;
}

export function showToast(message: string, opts: ToastOptions = {}): void {
  const { tone = "info", durationMs = 3000, actionLabel, onAction } = opts;
  const container = ensureToastContainer();
  const toast = document.createElement("div");
  toast.className = `analog-toast ${tone}`;

  const txt = document.createElement("span");
  txt.textContent = message;
  toast.appendChild(txt);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const dismiss = () => {
    if (timer !== undefined) clearTimeout(timer);
    toast.remove();
  };

  if (actionLabel && onAction) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "analog-toast-action";
    btn.textContent = actionLabel;
    btn.addEventListener("click", () => {
      dismiss();
      onAction();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  if (durationMs > 0) {
    timer = setTimeout(dismiss, durationMs);
  }
}

export interface ConfirmOptions {
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

export function showConfirm(
  title: string,
  message: string,
  opts: ConfirmOptions = {}
): Promise<boolean> {
  const { confirmText = "Conferma", cancelText = "Annulla", danger = false } = opts;
  if (confirmOverlay) confirmOverlay.remove();

  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "analog-confirm-overlay open";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const sheet = document.createElement("div");
    sheet.className = "analog-confirm-sheet";

    const h = document.createElement("strong");
    h.textContent = title;
    const p = document.createElement("p");
    p.textContent = message;

    const actions = document.createElement("div");
    actions.className = "analog-confirm-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "pop-btn pop-btn-soft";
    cancelBtn.textContent = cancelText;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = `pop-btn ${danger ? "pop-btn-accent" : "pop-btn-dark"}`;
    okBtn.textContent = confirmText;

    const done = (val: boolean) => {
      window.removeEventListener("keydown", onKey);
      overlay.remove();
      if (confirmOverlay === overlay) confirmOverlay = null;
      resolve(val);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done(false);
    };

    cancelBtn.addEventListener("click", () => done(false));
    okBtn.addEventListener("click", () => done(true));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) done(false);
    });
    window.addEventListener("keydown", onKey);

    actions.append(cancelBtn, okBtn);
    sheet.append(h, p, actions);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    confirmOverlay = overlay;
    okBtn.focus();
  });
}

function ensureBusyOverlay(): {
  overlay: HTMLElement;
  titleEl: HTMLElement;
  subEl: HTMLElement;
  fillEl: HTMLElement;
} {
  if (!busyOverlay || !document.body.contains(busyOverlay)) {
    const overlay = document.createElement("div");
    overlay.className = "analog-busy-overlay";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");

    const card = document.createElement("div");
    card.className = "analog-busy-card";

    const titleEl = document.createElement("strong");
    const subEl = document.createElement("small");
    const track = document.createElement("div");
    track.className = "progress-track";
    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill";
    fillEl.style.background = "var(--gold)";
    track.appendChild(fillEl);

    card.append(titleEl, subEl, track);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    busyOverlay = overlay;
  }
  const titleEl = busyOverlay.querySelector("strong") as HTMLElement;
  const subEl = busyOverlay.querySelector("small") as HTMLElement;
  const fillEl = busyOverlay.querySelector(".progress-fill") as HTMLElement;
  return { overlay: busyOverlay, titleEl, subEl, fillEl };
}

export function showBusy(title: string, subtitle = "", pct = 5): void {
  const { overlay, titleEl, subEl, fillEl } = ensureBusyOverlay();
  titleEl.textContent = title;
  subEl.textContent = subtitle;
  fillEl.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
  overlay.classList.add("open");
}

export function updateBusy(subtitle: string, pct: number): void {
  if (!busyOverlay || !busyOverlay.classList.contains("open")) return;
  const subEl = busyOverlay.querySelector("small") as HTMLElement | null;
  const fillEl = busyOverlay.querySelector(".progress-fill") as HTMLElement | null;
  if (subEl) subEl.textContent = subtitle;
  if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
}

export function hideBusy(): void {
  if (busyOverlay) busyOverlay.classList.remove("open");
}

export function shakeElement(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove("shake-blocked");
  void el.offsetWidth;
  el.classList.add("shake-blocked");
  setTimeout(() => el.classList.remove("shake-blocked"), 320);
}

export function makeAccessibleButton(el: HTMLElement, onActivate: (ev: Event) => void): void {
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.addEventListener("click", onActivate);
  el.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onActivate(e);
    }
  });
}
