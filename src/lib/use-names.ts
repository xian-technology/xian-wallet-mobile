import { useCallback, useEffect, useRef, useState } from "react";
import { nameOffer, ownedNames, type NameOffer, type NameOwnerClient, type OwnedName } from "@xian-tech/client";
import { activityNetworkKey } from "./local-activity";
import { OperationQueue } from "./operation-queue";
import { loadRememberedNames } from "./storage";
import { useWallet } from "./wallet-context";

/** How long to wait before asking again for the start time of a registration. */
const START_TIME_DELAY_MS = 1_500;

export interface AccountNames {
  /** Null on a network without a registry. */
  offer: NameOffer | null;
  owned: { names: OwnedName[]; complete: boolean };
}

interface Found extends Partial<AccountNames> {
  key: string;
  error: string | null;
}

async function readNames(client: NameOwnerClient, account: string, key: string): Promise<AccountNames> {
  const offer = await nameOffer(client, account);
  const owned = offer
    ? await ownedNames(client, account, await loadRememberedNames(key))
    : { names: [], complete: true };
  return { offer, owned };
}

/** The names of the account in use, and what a name costs on its network. */
export function useNames() {
  const { state, rpc } = useWallet();
  const key = activityNetworkKey(state);
  const account = state.publicKey ?? "";
  const current = useRef(key);
  current.current = key;
  const queue = useRef(new OperationQueue()).current;
  const [found, setFound] = useState<Found>({ key, error: null });

  /** One read at a time: a node answers only a few such questions at once. Null when it failed. */
  const reload = useCallback((): Promise<AccountNames | null> => queue.run(async () => {
    try {
      const names = await readNames(rpc.nameClient(), account, key);
      if (current.current === key) setFound({ key, ...names, error: null });
      return names;
    } catch (caught) {
      const error = caught instanceof Error ? caught.message : String(caught);
      if (current.current === key) setFound((before) => ({ ...(before.key === key ? before : { key }), error }));
      return null;
    }
  }), [rpc, account, key, queue]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    if (!found.owned?.names.some(({ expires }) => expires === null)) return;
    const timer = setTimeout(() => void reload(), START_TIME_DELAY_MS);
    return () => clearTimeout(timer);
  }, [found, reload]);

  const { offer, owned, error }: Omit<Found, "key"> = found.key === key ? found : { error: null };
  return { offer, owned, error, reload, key };
}
