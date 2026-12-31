import { useEffect, useState, useSyncExternalStore } from 'react';

/** How many API calls the user is waiting for right now. */
let pending = 0;
const listeners = new Set<() => void>();
const change = (by: number) => {
  pending += by;
  listeners.forEach((l) => l());
};

/** Show the loader until this call is done. For requests that don't go through the API slice, such as downloads. */
export async function withLoader<T>(call: PromiseLike<T>): Promise<T> {
  change(1);
  try {
    return await call;
  } finally {
    change(-1);
  }
}

/** The bell works in the background. */
const SILENT = new Set(['getNotifications', 'markNotificationsRead']);
const AFTER_SAVE_MS = 1000;
let saving = 0;
let lastSave = 0;

/** Same, for calls of the API slice: timed refreshes stay silent, reloading a list after a save does not. */
export async function withApiLoader<T>(info: { endpoint: string; type: 'query' | 'mutation'; forced?: boolean }, call: PromiseLike<T>): Promise<T> {
  if (SILENT.has(info.endpoint)) return call;
  if (info.type === 'mutation') {
    saving++;
    try {
      return await withLoader(call);
    } finally {
      saving--;
      lastSave = Date.now();
    }
  }
  const afterSave = saving > 0 || Date.now() - lastSave < AFTER_SAVE_MS;
  return info.forced && !afterSave ? call : withLoader(call);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** True while the user waits. Very quick calls don't flash, and it stays long enough to be seen. */
export function useApiLoading(): boolean {
  const busy = useSyncExternalStore(subscribe, () => pending > 0);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(busy), busy ? 120 : 300);
    return () => clearTimeout(timer);
  }, [busy]);
  return shown;
}
