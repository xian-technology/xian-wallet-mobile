import { AppState } from "react-native";
import type { Preferences } from "./preferences";

/** When the unlocked wallet locks itself. Not part of the wallet's state: pages must not start over when it moves. */
export type SessionDeadline = { current: number };

/** When a wallet used at `now` locks itself. */
export function sessionExpiry({ autoLockMinutes }: Pick<Preferences, "autoLockMinutes">, now: number): number {
  return autoLockMinutes === null ? Number.MAX_SAFE_INTEGER : now + autoLockMinutes * 60_000;
}

/** A timer set for longer fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** Timers can pause in the background, and using the wallet moves the deadline. Check it when due and on return. */
export function observeSessionExpiry(deadline: SessionDeadline, expire: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const check = () => {
    clearTimeout(timer);
    const left = deadline.current - Date.now();
    if (left <= 0) expire();
    else timer = setTimeout(check, Math.min(left, LONGEST_TIMER_MS));
  };
  check();
  const active = AppState.addEventListener("change", value => { if (value === "active") check(); });
  return () => { clearTimeout(timer); active.remove(); };
}

const USE_INTERVAL_MS = 10_000;

/** Calls `extend` for a touch, but not for each one: a deadline is a write to the phone's keychain. */
export function onUse(extend: () => void): () => void {
  let last = -Infinity;
  return () => {
    if (Date.now() - last < USE_INTERVAL_MS) return;
    last = Date.now();
    extend();
  };
}
