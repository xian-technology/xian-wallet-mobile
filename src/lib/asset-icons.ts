import {
  isMissingContractError,
  messageFromUnknown,
  updateAssetNetworkState,
} from "./assets";
import { updateWalletState, type StoredWalletState } from "./storage";

interface AssetIcons {
  logoUrl: string | null;
  logoSvg: string | null;
}

/**
 * Looks up the icons of tracked tokens that have none, and marks tokens the
 * network does not know. The lookups can take as long as the network does, so
 * only what they found is written, into the state as it is by then.
 */
export async function loadMissingAssetIcons(
  state: StoredWalletState,
  getTokenMetadata: (contract: string) => Promise<AssetIcons>
): Promise<StoredWalletState> {
  const icons = new Map<string, string>();
  const missing = new Map<string, string>();
  await Promise.all(
    state.watchedAssets
      .filter((asset) => !asset.icon?.trim())
      .map(async ({ contract }) => {
        try {
          const { logoUrl, logoSvg } = await getTokenMetadata(contract);
          const icon = logoUrl ?? logoSvg;
          if (icon) icons.set(contract, icon);
        } catch (error) {
          if (isMissingContractError(error)) missing.set(contract, messageFromUnknown(error));
        }
      })
  );
  if (icons.size + missing.size === 0) return state;

  const lastCheckedAt = new Date().toISOString();
  const updated = await updateWalletState((current) => {
    const withIcons = {
      ...current,
      watchedAssets: current.watchedAssets.map((asset) => {
        const icon = icons.get(asset.contract);
        return icon ? { ...asset, icon } : asset;
      }),
    };
    if (current.activeNetworkId !== state.activeNetworkId) return withIcons;
    return [...missing].reduce(
      (next, [contract, error]) =>
        updateAssetNetworkState(next, contract, { status: "not_found", lastCheckedAt, error }),
      withIcons
    );
  });
  return updated ?? state;
}
