import { useSyncExternalStore } from "react";
import { AppState, type AppStateStatus } from "react-native";

function subscribe(onChange: () => void): () => void {
  const listener = AppState.addEventListener("change", onChange);
  return () => listener.remove();
}

/** Whether the app is in front ("active"), covered for a moment ("inactive") or away ("background"). */
export function useAppState(): AppStateStatus {
  return useSyncExternalStore(subscribe, () => AppState.currentState);
}
