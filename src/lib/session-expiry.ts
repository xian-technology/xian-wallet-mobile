import { AppState } from "react-native";

/** Timers can pause in the background. Recheck the same deadline on return. */
export function observeSessionExpiry(expiresAt: number, expire: () => void): () => void {
  const check = () => { if (Date.now() >= expiresAt) expire(); };
  const timer = setTimeout(check, Math.max(0, expiresAt - Date.now()));
  const active = AppState.addEventListener("change", value => { if (value === "active") check(); });
  return () => { clearTimeout(timer); active.remove(); };
}
