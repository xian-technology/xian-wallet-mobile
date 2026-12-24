import { useCallback, useEffect, useState } from "react";
import {
  getWalletConnectState,
  initializeWalletConnect,
  subscribeWalletConnect,
  type WalletConnectRuntimeState,
} from "./walletconnect";

/** What apps are connected and ask for, kept current, and a way to read it at once. */
export function useWalletConnect(): [WalletConnectRuntimeState, () => void] {
  const [state, setState] = useState<WalletConnectRuntimeState>(() => getWalletConnectState());
  const sync = useCallback(() => setState(getWalletConnectState()), []);
  useEffect(() => {
    const unsubscribe = subscribeWalletConnect(sync);
    void initializeWalletConnect().then(sync);
    return unsubscribe;
  }, [sync]);
  return [state, sync];
}
