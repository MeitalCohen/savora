/**
 * Install-prompt state for the installable PWA.
 *
 * Android Chrome fires `beforeinstallprompt` once the app meets the installability criteria. The
 * event is kept until the user taps our install button: it can only be used once, and only from a
 * user gesture. The profile card and the account menu both read this module, so the event has to
 * be captured even when neither is on screen.
 */
export type PwaInstallState = {
  canInstall: boolean;
  installed: boolean;
};

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const SERVER_STATE: PwaInstallState = { canInstall: false, installed: false };

let promptEvent: BeforeInstallPromptEvent | null = null;
let installed = false;
let initialized = false;
let snapshot: PwaInstallState = SERVER_STATE;
const listeners = new Set<() => void>();

/** True when the page runs as the installed app rather than in a browser tab. */
export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function emit(): void {
  const next: PwaInstallState = { canInstall: promptEvent !== null, installed };
  if (next.canInstall === snapshot.canInstall && next.installed === snapshot.installed) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

/** Starts listening for the browser's install events. Safe to call on every page load. */
export function initPwaInstall(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  installed = isStandaloneDisplayMode();

  window.addEventListener("beforeinstallprompt", (event) => {
    // Suppress Chrome's own banner: Savora offers its own install button where it is discoverable.
    event.preventDefault();
    promptEvent = event as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    installed = true;
    emit();
  });

  emit();
}

export function subscribePwaInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPwaInstallSnapshot(): PwaInstallState {
  return snapshot;
}

export function getPwaInstallServerSnapshot(): PwaInstallState {
  return SERVER_STATE;
}

/** Shows the browser's install dialog. The captured event is consumed even if the user cancels. */
export async function promptPwaInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = promptEvent;
  if (!event) return "unavailable";
  promptEvent = null;
  emit();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome;
}
