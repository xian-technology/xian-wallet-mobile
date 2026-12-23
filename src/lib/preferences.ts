import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Theme } from "../theme";

const PREFS_KEY = "xian_prefs";

export interface Preferences {
  quickActionsPosition: "top" | "bottom";
  hideQuickActionLabels: boolean;
  theme: Theme;
  /** The user has a recovery phrase and has not confirmed saving it. */
  phraseUnsaved: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  quickActionsPosition: "top",
  hideQuickActionLabels: false,
  theme: "system",
  phraseUnsaved: false,
};

export async function loadPreferences(): Promise<Preferences> {
  const raw = await AsyncStorage.getItem(PREFS_KEY);
  if (!raw) return { ...DEFAULT_PREFERENCES };
  try {
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export async function savePreferences(prefs: Preferences): Promise<void> {
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
