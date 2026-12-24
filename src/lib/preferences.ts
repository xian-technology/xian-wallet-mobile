import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Theme } from "../theme";
import type { FiatCurrency } from "./fiat";

const PREFS_KEY = "xian_prefs";

/** Minutes without use until the wallet locks itself; null is never. */
export const AUTO_LOCK_CHOICES = [1, 5, 15, 30, 60, null] as const;
export type AutoLockMinutes = (typeof AUTO_LOCK_CHOICES)[number];

export interface Preferences {
  quickActionsPosition: "top" | "bottom";
  hideQuickActionLabels: boolean;
  theme: Theme;
  /** The user has a recovery phrase and has not confirmed saving it. */
  phraseUnsaved: boolean;
  autoLockMinutes: AutoLockMinutes;
  fiatCurrency: FiatCurrency;
  /** Home shows the balance in the fiat currency instead of XIAN. */
  showFiat: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  quickActionsPosition: "top",
  hideQuickActionLabels: false,
  theme: "system",
  phraseUnsaved: false,
  autoLockMinutes: 5,
  fiatCurrency: "USD",
  showFiat: false,
};

export async function loadPreferences(): Promise<Preferences> {
  const raw = await AsyncStorage.getItem(PREFS_KEY);
  if (!raw) return { ...DEFAULT_PREFERENCES };
  try {
    const prefs: Preferences = { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
    // A damaged setting must not keep the wallet open.
    const { autoLockMinutes } = AUTO_LOCK_CHOICES.includes(prefs.autoLockMinutes) ? prefs : DEFAULT_PREFERENCES;
    return { ...prefs, autoLockMinutes };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export async function savePreferences(prefs: Preferences): Promise<void> {
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
