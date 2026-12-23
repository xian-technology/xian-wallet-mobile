import { useState } from "react";
import { isMissingContractError, updateAssetNetworkState } from "./assets";
import { updateWalletState } from "./storage";
import { useWallet } from "./wallet-context";

/** Adds a token to the user's list, by its contract name. */
export function useTrackAsset() {
  const { state, rpc, refresh, refreshBalances, showToast } = useWallet();
  const [busy, setBusy] = useState(false);
  /** A contract this network does not have: the user decides whether to list it anyway. */
  const [missing, setMissing] = useState<string | null>(null);

  const metadataOf = async (contract: string) => {
    try {
      const metadata = await rpc.getTokenMetadata(contract);
      if (metadata?.name || metadata?.symbol) return metadata;
      showToast(`No token found at ${contract}.`, "danger");
    } catch (error) {
      if (isMissingContractError(error)) {
        setMissing(contract);
      } else {
        showToast(error instanceof Error ? `Couldn't load ${contract}: ${error.message}` : `Couldn't load ${contract}.`, "danger");
      }
    }
    return null;
  };

  const save = async (contract: string, metadata: Awaited<ReturnType<typeof metadataOf>>) => {
    await updateWalletState((current) => updateAssetNetworkState(
      {
        ...current,
        watchedAssets: [
          ...current.watchedAssets.filter((asset) => asset.contract !== contract),
          {
            contract,
            name: metadata?.name ?? undefined,
            symbol: metadata?.symbol ?? undefined,
            icon: metadata?.logoUrl ?? metadata?.logoSvg ?? undefined
          }
        ]
      },
      contract,
      {
        status: metadata ? "available" : "not_found",
        lastCheckedAt: new Date().toISOString(),
        error: metadata ? undefined : "Token contract not found on this network"
      }
    ));
    showToast(`Added ${metadata?.symbol ?? contract}.`, "success");
    await refresh();
    await refreshBalances();
  };

  const whileBusy = async (work: () => Promise<boolean>): Promise<boolean> => {
    setBusy(true);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  };

  /** Resolves to whether the token is in the list now. */
  const add = (input: string) => whileBusy(async () => {
    const contract = input.trim();
    if (!contract) return false;
    if (state.watchedAssets.some((asset) => asset.contract === contract)) {
      showToast("Already in your list.", "warning");
      return false;
    }
    const metadata = await metadataOf(contract);
    if (metadata) await save(contract, metadata);
    return metadata !== null;
  });

  const addMissing = () => whileBusy(async () => {
    if (!missing) return false;
    await save(missing, null);
    setMissing(null);
    return true;
  });

  return { add, addMissing, busy, missing, forgetMissing: () => setMissing(null) };
}
