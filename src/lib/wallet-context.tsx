import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { observeSessionExpiry } from "./session-expiry";
import {
  type StoredWalletState,
  type Contact,
  loadWalletState,
  loadContacts,
  saveContacts,
  updateWalletState,
} from "./storage";
import { loadUnlockedWalletMaterial } from "./wallet-controller";
import { XianRpcClient } from "./rpc-client";
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences, type Preferences } from "./preferences";
import { applyTheme } from "../theme";
import {
  activityNetworkKey,
  makeLocalActivityTx,
  saveLocalActivityTx,
  type SubmittedActivityTx,
} from "./local-activity";
import type { TxHistoryRecord } from "./rpc-client";
import { updateAssetNetworkState } from "./assets";
import { loadMissingAssetIcons } from "./asset-icons";
import { rpcClientForState } from "./network-client";

export type { StoredWalletState, Contact };

export interface WalletAccount {
  index: number;
  publicKey: string;
  name: string;
}

export interface WalletState {
  loading: boolean;
  hasWallet: boolean;
  unlocked: boolean;
  sessionExpiresAt?: number;
  publicKey?: string;
  accounts: WalletAccount[];
  activeAccountIndex: number;
  seedSource?: "privateKey" | "mnemonic";
  rpcUrl: string;
  dashboardUrl?: string;
  activeNetworkId?: string;
  activeNetworkName?: string;
  networkPresets: StoredWalletState["networkPresets"];
  watchedAssets: StoredWalletState["watchedAssets"];
  assetNetworkStates: NonNullable<StoredWalletState["assetNetworkStates"]>;
  trustedDappPolicies: NonNullable<StoredWalletState["trustedDappPolicies"]>;
  assetBalances: Record<string, string | null>;
  balancesLoading: boolean;
  contacts: Contact[];
}

export interface ActivityRefreshRequest {
  networkKey: string;
  localTx?: TxHistoryRecord;
}

export type ToastTone = "success" | "danger" | "warning" | "info";
export type ToastIcon = ToastTone | "none";

export interface ToastAction {
  label: string;
  url: string;
}

export interface ToastOptions {
  detail?: string;
  action?: ToastAction;
  icon?: ToastIcon;
  duration?: number;
}

export type ToastMessage = ({
  message: string;
  tone: ToastTone;
} & ToastOptions) | null;

export interface WalletContextValue {
  state: WalletState;
  refresh: () => Promise<void>;
  refreshBalances: () => Promise<void>;
  setContacts: (contacts: Contact[]) => Promise<void>;
  rpc: XianRpcClient;
  controller: ReturnType<typeof import("./wallet-controller").createWalletController> | null;
  toast: ToastMessage;
  showToast: (message: string, tone?: ToastTone, options?: ToastOptions) => void;
  clearToast: () => void;
  prefs: Preferences;
  updatePrefs: (update: Partial<Preferences>) => Promise<void>;
  activityRefreshRequest: ActivityRefreshRequest | null;
  notifyActivityChanged: (tx?: SubmittedActivityTx) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WalletState>({
    loading: true,
    hasWallet: false,
    unlocked: false,
    accounts: [],
    activeAccountIndex: 0,
    rpcUrl: "http://127.0.0.1:26657",
    networkPresets: [],
    watchedAssets: [],
    assetNetworkStates: {},
    trustedDappPolicies: [],
    assetBalances: {},
    balancesLoading: false,
    contacts: [],
  });

  const [controller, setController] = useState<WalletContextValue["controller"]>(null);
  const [toast, setToast] = useState<ToastMessage>(null);
  const [prefs, setPrefs] = useState(DEFAULT_PREFERENCES);
  const [activityRefreshRequest, setActivityRefreshRequest] = useState<ActivityRefreshRequest | null>(null);
  const rpcRef = useRef(new XianRpcClient("http://127.0.0.1:26657"));
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showToast = useCallback(
    (message: string, tone: ToastTone = "info", options: ToastOptions = {}) => {
      setToast({ message, tone, ...options });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      const duration = options.duration ?? (options.action ? 6000 : 3000);
      toastTimer.current = setTimeout(() => setToast(null), duration);
    },
    []
  );

  const clearToast = useCallback(() => {
    setToast(null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const updatePrefs = useCallback(async (update: Partial<Preferences>) => {
    const next = { ...prefs, ...update };
    setPrefs(next);
    await savePreferences(next);
  }, [prefs]);

  useEffect(() => applyTheme(prefs.theme), [prefs.theme]);

  const activityKey = activityNetworkKey(state);
  const notifyActivityChanged = useCallback((tx?: SubmittedActivityTx) => {
    const localTx = tx ? makeLocalActivityTx(tx) : null;
    if (localTx) {
      void saveLocalActivityTx(activityKey, localTx).catch(() => undefined);
    }
    setActivityRefreshRequest({
      networkKey: activityKey,
      localTx: localTx ?? undefined,
    });
  }, [activityKey]);

  const refresh = useCallback(async () => {
    let walletState = await loadWalletState();
    const session = await loadUnlockedWalletMaterial();
    const contacts = await loadContacts();

    if (walletState) {
      rpcRef.current = rpcClientForState(walletState);
      walletState = await loadMissingAssetIcons(walletState, (contract) =>
        rpcRef.current.getTokenMetadata(contract));
    }

    const activePreset = walletState
      ? walletState.networkPresets.find((p) => p.id === walletState.activeNetworkId) ?? walletState.networkPresets[0]
      : undefined;

    const accounts: WalletAccount[] = walletState?.accounts
      ? walletState.accounts.map((a) => ({
          index: a.index,
          publicKey: a.publicKey,
          name: a.name,
        }))
      : [];

    setState((prev) => ({
      ...prev,
      loading: false,
      hasWallet: walletState != null,
      unlocked: session != null && session.expiresAt > Date.now(),
      sessionExpiresAt: session?.expiresAt,
      publicKey: walletState?.publicKey,
      accounts,
      activeAccountIndex: walletState?.activeAccountIndex ?? 0,
      seedSource: walletState?.seedSource,
      rpcUrl: walletState?.rpcUrl ?? "http://127.0.0.1:26657",
      dashboardUrl: walletState?.dashboardUrl,
      activeNetworkId: walletState?.activeNetworkId,
      activeNetworkName: activePreset?.name,
      networkPresets: walletState?.networkPresets ?? [],
      watchedAssets: walletState?.watchedAssets ?? [],
      assetNetworkStates: walletState?.assetNetworkStates ?? {},
      trustedDappPolicies: walletState?.trustedDappPolicies ?? [],
      contacts,
    }));
  }, []);

  const refreshBalances = useCallback(async () => {
    const walletState = await loadWalletState();
    if (!walletState) return;

    setState((prev) => ({ ...prev, balancesLoading: true }));

    const balanceResults = await rpcRef.current.getMultipleBalanceResults(
      walletState.publicKey,
      walletState.watchedAssets
    );
    const balances = Object.fromEntries(
      balanceResults.map((result) => [result.contract, result.balance])
    );
    const lastCheckedAt = new Date().toISOString();
    const updated = await updateWalletState((latest) =>
      latest.publicKey !== walletState.publicKey || latest.activeNetworkId !== walletState.activeNetworkId
        ? latest
        : balanceResults.reduce(
            (next, { contract, status, error }) =>
              updateAssetNetworkState(next, contract, { status, lastCheckedAt, error }),
            latest
          ));

    setState((prev) => ({
      ...prev,
      assetBalances: balances,
      assetNetworkStates: updated?.assetNetworkStates ?? {},
      balancesLoading: false,
    }));
  }, []);

  const setContactsFn = useCallback(async (contacts: Contact[]) => {
    await saveContacts(contacts);
    setState((prev) => ({ ...prev, contacts }));
  }, []);

  useEffect(() => {
    import("./wallet-controller").then((mod) => {
      setController(mod.createWalletController());
    });
    loadPreferences().then(setPrefs);
    refresh();
  }, [refresh]);

  useEffect(() => {
    const expiresAt = state.sessionExpiresAt;
    if (!state.unlocked || !expiresAt) return;
    return observeSessionExpiry(expiresAt, () => {
      setState(s => s.sessionExpiresAt === expiresAt ? { ...s, unlocked: false, sessionExpiresAt: undefined } : s);
    });
  }, [state.unlocked, state.sessionExpiresAt]);

  // Auto-fetch balances when unlocked
  useEffect(() => {
    if (state.unlocked && state.hasWallet && !state.loading) {
      refreshBalances();
    }
  }, [state.unlocked, state.hasWallet, state.loading, state.publicKey, refreshBalances]);

  return (
    <WalletContext.Provider
      value={{
        state,
        refresh,
        refreshBalances,
        setContacts: setContactsFn,
        rpc: rpcRef.current,
        controller,
        toast,
        showToast,
        clearToast,
        prefs,
        updatePrefs,
        activityRefreshRequest,
        notifyActivityChanged,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used within WalletProvider");
  return ctx;
}
