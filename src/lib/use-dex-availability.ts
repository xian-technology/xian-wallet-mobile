import { useCallback, useEffect, useState } from "react";
import { DEX_ROUTER, dexNetworkKey, loadDexSnapshot } from "./dex";
import { loadDexAvailability, saveDexAvailability } from "./storage";
import { useWallet } from "./wallet-context";

export interface DexAvailability {
  status: "checking" | "available" | "unavailable";
  reason?: string;
}

/** Whether the network has a DEX to swap on; once found, it is remembered. */
export function useDexAvailability(): DexAvailability & { recheck: () => Promise<void> } {
  const { state, rpc } = useWallet();
  const networkKey = dexNetworkKey(state);
  const [found, setFound] = useState<DexAvailability & { networkKey: string }>({ networkKey, status: "checking" });

  const check = useCallback(async (): Promise<DexAvailability> => {
    try {
      const snapshot = await loadDexSnapshot(state, rpc);
      if (!snapshot.available) {
        return { status: "unavailable", reason: snapshot.reason };
      }
      await saveDexAvailability({ networkKey, contract: DEX_ROUTER, checkedAt: new Date().toISOString() });
      return { status: "available" };
    } catch (error) {
      return { status: "unavailable", reason: error instanceof Error ? error.message : undefined };
    }
    // The snapshot reads these parts of the wallet only.
  }, [networkKey, rpc, state.publicKey, state.watchedAssets]);

  useEffect(() => {
    if (!state.publicKey) return;
    let current = true;
    void (async () => {
      const remembered = await loadDexAvailability(networkKey).catch(() => null);
      const result = remembered?.contract === DEX_ROUTER ? { status: "available" as const } : await check();
      if (current) setFound({ networkKey, ...result });
    })();
    return () => { current = false; };
  }, [check, networkKey, state.publicKey]);

  const recheck = useCallback(async () => {
    setFound({ networkKey, ...(await check()) });
  }, [check, networkKey]);

  // An answer about another network says nothing about this one.
  return { ...(found.networkKey === networkKey ? found : { status: "checking" }), recheck };
}
