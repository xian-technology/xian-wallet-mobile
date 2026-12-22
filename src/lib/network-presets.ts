import type { StoredWalletState } from "./storage";

export type NetworkPreset = StoredWalletState["networkPresets"][number];

/** The wallet uses this network's endpoints from now on. */
export function selectNetwork(state: StoredWalletState, preset: NetworkPreset): StoredWalletState {
  return {
    ...state,
    activeNetworkId: preset.id,
    rpcUrl: preset.rpcUrl,
    dashboardUrl: preset.dashboardUrl,
  };
}

/** Adds the network or replaces the one with its id; the active one takes effect at once. */
export function putNetwork(state: StoredWalletState, preset: NetworkPreset): StoredWalletState {
  const known = state.networkPresets.some((entry) => entry.id === preset.id);
  const next = {
    ...state,
    networkPresets: known
      ? state.networkPresets.map((entry) => entry.id === preset.id ? { ...entry, ...preset } : entry)
      : [...state.networkPresets, preset],
  };
  return state.activeNetworkId === preset.id ? selectNetwork(next, preset) : next;
}

export function removeNetwork(state: StoredWalletState, id: string): StoredWalletState {
  const networkPresets = state.networkPresets.filter((entry) => entry.id !== id);
  const [fallback] = networkPresets;
  const next = { ...state, networkPresets };
  return state.activeNetworkId === id && fallback ? selectNetwork(next, fallback) : next;
}
