import { useCallback, useEffect, useRef, useState } from "react";
import { ChainMismatchError } from "./network-security";
import type { XianRpcClient } from "./rpc-client";

/** What the node of the active network says: `mismatch` is a node of another chain than the one configured. */
export type NetworkStatus = "checking" | "ready" | "unreachable" | "mismatch";

const ANSWER_WITHIN_MS = 3_000;
const CHECK_EVERY_MS = 30_000;

async function askNode(rpc: XianRpcClient): Promise<NetworkStatus> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ANSWER_WITHIN_MS);
  });
  try {
    return (await Promise.race([rpc.signingChainId(), tooLate])) ? "ready" : "unreachable";
  } catch (error) {
    return error instanceof ChainMismatchError ? "mismatch" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

/** Watches the active network's node while `watching`. */
export function useNetworkStatus(rpc: XianRpcClient, watching: boolean) {
  const [networkStatus, setStatus] = useState<NetworkStatus>("checking");
  const asked = useRef(0);

  const checkNetwork = useCallback(async () => {
    const id = ++asked.current;
    const status = await askNode(rpc);
    // Only the last question counts: an earlier one may have gone to another node.
    if (id === asked.current) setStatus(status);
    return status;
  }, [rpc]);

  useEffect(() => {
    if (!watching) return;
    setStatus("checking");
    void checkNetwork();
    const interval = setInterval(checkNetwork, CHECK_EVERY_MS);
    return () => clearInterval(interval);
  }, [checkNetwork, watching]);

  return { networkStatus, checkNetwork };
}
