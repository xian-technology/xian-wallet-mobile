import { useEffect, useState } from "react";
import type { NamedAccount } from "@xian-tech/client";
import type { XianRpcClient } from "./rpc-client";

/**
 * The name and picture of the account in use, as far as its network knows them.
 * They are looked up again whenever `balances` are new: on pulling down, after a transaction.
 */
export function useAccountProfile(
  rpc: XianRpcClient,
  account: string | undefined,
  network: string | undefined,
  watching: boolean,
  balances?: object
): NamedAccount | null {
  const [found, setFound] = useState<{ network?: string; profile: NamedAccount | null }>({ profile: null });

  useEffect(() => {
    if (!watching || !account) return;
    let current = true;
    void rpc.lookupAccount(account).catch(() => null).then((profile) => {
      if (current) setFound({ network, profile });
    });
    return () => { current = false; };
  }, [rpc, account, network, watching, balances]);

  return found.network === network && found.profile?.account === account ? found.profile : null;
}
