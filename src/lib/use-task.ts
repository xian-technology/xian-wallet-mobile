import { useState } from "react";
import { useWallet } from "./wallet-context";

/**
 * Runs what a button starts: the button waits meanwhile, and a failure is said
 * in a toast. Resolves to whether the work went through.
 */
export function useTask() {
  const { showToast } = useWallet();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      await work();
      if (done) showToast(done, "success");
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "That did not work.", "danger");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
