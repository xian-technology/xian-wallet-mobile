import { useState } from "react";

/** An amount as typed, or all there is ("Max"), which follows the balance until something is typed. */
export function useAmount(balance: string) {
  const [typed, setAmount] = useState<string | null>("");
  return { amount: typed ?? balance, isMax: typed === null, setAmount, takeAll: () => setAmount(null) };
}
