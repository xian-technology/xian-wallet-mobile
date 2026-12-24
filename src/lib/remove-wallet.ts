import type { WalletContextValue } from "./wallet-context";
import { endOrphanedSessions } from "./walletconnect";

/** Deletes the wallet from this device and ends its connections to sites. */
export async function removeWallet(controller: WalletContextValue["controller"]): Promise<void> {
  if (!controller) return;
  await controller.removeWallet();
  // The wallet is gone either way; a site that cannot be told now is told at the next start.
  void endOrphanedSessions().catch(() => undefined);
}
