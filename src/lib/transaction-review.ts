import { useEffect, useRef, useState } from "react";
import type { SendOutcome } from "./rpc-client";
import { transactionFailed } from "./transaction-notifications";
import { loadUnlockedWalletMaterial } from "./wallet-controller";

interface ReviewWalletState {
  publicKey?: string;
  rpcUrl?: string;
  activeNetworkId?: string;
  unlocked?: boolean;
  networkPresets?: ReadonlyArray<{ id: string; chainId?: string }>;
}

function contextKey(state: ReviewWalletState): string {
  const preset = state.networkPresets?.find((entry) => entry.id === state.activeNetworkId);
  return JSON.stringify([state.publicKey, state.rpcUrl, state.activeNetworkId, preset?.chainId]);
}

function requireContext(expected: string | null, current: string): void {
  if (expected === null || expected !== current) {
    throw new Error("Wallet account or network changed. Review the transaction again.");
  }
}

interface Review {
  key: string;
  sending: boolean;
}

async function submitReview(
  reviewed: { current: Review | null },
  send: () => Promise<SendOutcome | undefined>,
  setPending: (pending: boolean) => void,
) {
  const review = reviewed.current;
  if (!review || review.sending) return;
  review.sending = true;
  const result = await send();
  // An unresolved send may commit before another press. The SDK can
  // then assign a fresh nonce, so never reuse that review.
  if (!result || transactionFailed(result)) review.sending = false;
  else if (!result.finalized && review === reviewed.current) setPending(true);
}

/** A review and its eventual signing key must belong to the same wallet context. */
export function useTransactionReview(state: ReviewWalletState, reset: () => void) {
  const key = contextKey(state);
  const current = useRef(key);
  const reviewed = useRef<Review | null>(null);
  const [pending, setPending] = useState(false);
  const resetReview = useRef(reset);
  current.current = key;
  resetReview.current = reset;
  useEffect(() => {
    reviewed.current = null;
    setPending(false);
    resetReview.current();
  }, [key, state.unlocked]);
  return {
    capture: () => key,
    confirm: (captured: string) => {
      if (captured !== current.current) return false;
      reviewed.current = { key: captured, sending: false };
      setPending(false);
      return true;
    },
    pending,
    submit: (send: () => Promise<SendOutcome | undefined>) =>
      submitReview(reviewed, send, setPending),
    loadMaterial: async () => {
      const expected = reviewed.current?.key ?? null;
      requireContext(expected, current.current);
      const material = await loadUnlockedWalletMaterial();
      if (!material) throw new Error("Wallet is locked");
      requireContext(expected, contextKey(material.state));
      requireContext(expected, current.current);
      return material;
    }
  };
}
