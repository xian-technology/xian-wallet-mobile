import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { XianRpcClient } from "./rpc-client";
import type { ReceivedAmount } from "./transfer-feed";

const READ_EVERY_MS = 30_000;

interface LiveBalances {
  rpc: Pick<XianRpcClient, "watchTransfers">;
  /** Whose balances these are: a network and an account on it. */
  account: string;
  address: string | undefined;
  contracts: string[];
  /** The wallet is there and unlocked. */
  open: boolean;
  /** The node answers, for the network it is configured for. */
  reachable: boolean;
  refreshBalances: () => Promise<void>;
  onReceived: (received: ReceivedAmount[]) => void;
}

function useInFront(): boolean {
  const [inFront, setInFront] = useState(true);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (status) => setInFront(status !== "background"));
    return () => listener.remove();
  }, []);
  return inFront;
}

/**
 * Keeps the balances current while the wallet is open and in front. The node
 * tells of transfers at once; reading regularly catches what it cannot tell:
 * tokens without the usual event, unlisted ones, and what a lost connection missed.
 */
export function useLiveBalances({
  rpc, account, address, contracts, open, reachable, refreshBalances, onReceived
}: LiveBalances): void {
  const watching = useInFront() && open;
  const tokens = contracts.join();
  const say = useRef(onReceived);
  useEffect(() => { say.current = onReceived; }, [onReceived]);

  useEffect(() => {
    if (!watching) return;
    void refreshBalances();
    const timer = setInterval(refreshBalances, READ_EVERY_MS);
    return () => clearInterval(timer);
  }, [watching, account, refreshBalances]);

  useEffect(() => {
    if (!watching || !reachable || !address || !tokens) return;
    return rpc.watchTransfers(address, tokens.split(","), (received) => {
      void refreshBalances();
      if (received.length > 0) say.current(received);
    });
  }, [watching, reachable, rpc, address, tokens, refreshBalances]);
}
