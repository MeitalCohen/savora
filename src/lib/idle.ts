type IdleWindow = {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * Runs a low-priority background task once the browser is idle, with a timeout fallback for
 * browsers without `requestIdleCallback`. Returns a cleanup function that cancels it.
 */
export function scheduleIdleTask(task: () => void, timeoutMs = 3_000): () => void {
  if (typeof window === "undefined") return () => {};

  const idleWindow = window as typeof window & IdleWindow;
  if (
    typeof idleWindow.requestIdleCallback === "function" &&
    typeof idleWindow.cancelIdleCallback === "function"
  ) {
    const id = idleWindow.requestIdleCallback(task, { timeout: timeoutMs });
    return () => idleWindow.cancelIdleCallback?.(id);
  }

  const id = window.setTimeout(task, Math.min(timeoutMs, 1_500));
  return () => window.clearTimeout(id);
}
