import React, { useState } from "react";
import { View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Amount } from "../components/Amount";
import { ConfirmDialog } from "../components/AppDialog";
import { Empty, Pill } from "../components/Banner";
import { Button, IconButton } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { Group, Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { TokenAvatar } from "../components/TokenAvatar";
import { Txt } from "../components/Txt";
import { assetSymbol, isAssetUnavailableOnActiveNetwork, removeAssetNetworkState, unavailableAssetLabel } from "../lib/assets";
import { DEFAULT_DECIMALS, formatBalance } from "../lib/format";
import { lightTap } from "../lib/haptics";
import { updateWalletState } from "../lib/storage";
import { useTask } from "../lib/use-task";
import { useWallet } from "../lib/wallet-context";
import type { RootStackScreenProps } from "../navigation/types";

const MAX_DECIMALS = 18;

export function TokenDetailScreen({ route, navigation }: RootStackScreenProps<"TokenDetail">) {
  const { state, refresh, showToast } = useWallet();
  const { contract } = route.params;
  const { busy, run } = useTask();
  const [removing, setRemoving] = useState(false);

  const asset = state.watchedAssets.find((candidate) => candidate.contract === contract);
  if (!asset) {
    return <Screen><Empty icon="layers" title="Not in your list">This asset is no longer tracked.</Empty></Screen>;
  }

  const symbol = assetSymbol(asset);
  const native = contract === "currency";
  const missing = isAssetUnavailableOnActiveNetwork(state, asset);
  const decimals = asset.decimals ?? DEFAULT_DECIMALS;

  const setDecimals = async (value: number) => {
    lightTap();
    await updateWalletState((wallet) => ({
      ...wallet,
      watchedAssets: wallet.watchedAssets.map((candidate) =>
        candidate.contract === contract ? { ...candidate, decimals: value } : candidate)
    }));
    await refresh();
  };

  const remove = async () => {
    const removed = await run(async () => {
      await updateWalletState((wallet) => removeAssetNetworkState({
        ...wallet,
        watchedAssets: wallet.watchedAssets.filter((candidate) => candidate.contract !== contract)
      }, contract));
      await refresh();
    }, `${symbol} removed.`);
    if (removed) navigation.goBack();
  };

  return (
    <Screen
      footer={
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button title="Receive" icon="arrow-down" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate("Receive")} />
          <Button title="Send" icon="arrow-up" disabled={missing} style={{ flex: 1 }} onPress={() => navigation.navigate("Send", { token: contract })} />
        </View>
      }
    >
      <View style={{ alignItems: "center", gap: 12, paddingVertical: 18 }}>
        <TokenAvatar contract={contract} symbol={symbol} icon={asset.icon} tracked size={60} />
        <Amount kind="hero" value={formatBalance(state.assetBalances[contract], asset.decimals)} unit={symbol} />
        {missing && <Pill tone="warning">{unavailableAssetLabel(state)}</Pill>}
      </View>

      <Card>
        {asset.name && <Fact label="Name" value={asset.name} />}
        <Fact
          label="Contract"
          value={contract}
          mono
          onPress={() => void Clipboard.setStringAsync(contract).then(() => showToast("Contract name copied.", "success"))}
        />
      </Card>

      <Group>
        <Row
          title="Decimals shown"
          note="Only changes how the balance is written"
          noteLines={2}
          end={
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <IconButton icon="minus" label="Fewer decimals" disabled={decimals === 0} onPress={() => void setDecimals(decimals - 1)} />
              <Txt kind="title" style={{ minWidth: 22, textAlign: "center" }}>{decimals}</Txt>
              <IconButton icon="plus" label="More decimals" disabled={decimals >= MAX_DECIMALS} onPress={() => void setDecimals(decimals + 1)} />
            </View>
          }
        />
        {!native && <Row title="Remove from my list" note="Your balance stays on the network" icon="trash-2" onPress={() => setRemoving(true)} />}
      </Group>

      <ConfirmDialog
        visible={removing}
        title={`Remove ${symbol}?`}
        message="It leaves your list. Your balance stays on the network, and you can add the token again."
        confirmTitle="Remove"
        loading={busy}
        onCancel={() => setRemoving(false)}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}
