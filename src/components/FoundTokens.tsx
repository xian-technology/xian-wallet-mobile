import React, { useEffect, useState } from "react";
import type { XianTokenBalance } from "@xian-tech/client";
import { assetSubline } from "../lib/assets";
import { formatBalance } from "../lib/format";
import { useTrackAsset } from "../lib/use-track-asset";
import { useWallet } from "../lib/wallet-context";
import { Amount } from "./Amount";
import { IconButton } from "./Button";
import { Group, Row } from "./Row";
import { TokenAvatar } from "./TokenAvatar";
import { Txt } from "./Txt";

/** The tokens the account holds without having them in its list. */
function useFoundTokens(): XianTokenBalance[] {
  const { state, rpc } = useWallet();
  const key = JSON.stringify([state.activeNetworkId, state.rpcUrl, state.publicKey]);
  const [held, setHeld] = useState<{ key: string; tokens: XianTokenBalance[] }>();

  // New balances come with every refresh: the tokens follow them.
  useEffect(() => {
    if (!state.publicKey) return;
    let current = true;
    rpc.getTokenBalances(state.publicKey).then((tokens) => {
      if (current) setHeld({ key, tokens });
    }, () => undefined); // Without an answer, what is known of this account stays.
    return () => { current = false; };
  }, [key, rpc, state.assetBalances, state.publicKey]);

  if (held?.key !== key) return [];
  const listed = new Set(state.watchedAssets.map(({ contract }) => contract));
  return held.tokens.filter(({ contract }) => !listed.has(contract));
}

/** Offers the tokens somebody sent or a swap brought. Anyone can send any, so the user decides what to list. */
export function FoundTokens({ limit = Infinity, onMore }: { limit?: number; onMore?: () => void }) {
  const found = useFoundTokens();
  const { add, busy } = useTrackAsset();
  if (found.length === 0) return null;
  return (
    <>
      <Group title="Found on your address">
        {found.slice(0, limit).map(({ contract, name, symbol, balance }) => {
          const label = symbol ?? contract;
          return (
            <Row
              key={contract}
              title={label}
              note={assetSubline({ contract, name })}
              lead={<TokenAvatar contract={contract} symbol={label} tracked={false} />}
              end={
                <>
                  <Amount kind="title" value={formatBalance(balance, undefined)} style={{ flexShrink: 1, maxWidth: "48%", textAlign: "right" }} />
                  <IconButton icon="plus" label={`Add ${label}, ${contract}`} disabled={busy} onPress={() => void add(contract)} />
                </>
              }
            />
          );
        })}
        {found.length > limit && <Row title={`${found.length - limit} more`} leads="in" onPress={onMore} />}
      </Group>
      <Txt kind="note" tone="muted">Anyone can send you a token with any name. Add only those you expect.</Txt>
    </>
  );
}
