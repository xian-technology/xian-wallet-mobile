import React, { useState } from "react";
import { View } from "react-native";
import { AppDialog } from "../components/AppDialog";
import { Button } from "../components/Button";
import { FoundTokens } from "../components/FoundTokens";
import { CODE_INPUT, Input } from "../components/Input";
import { moved, ReorderList } from "../components/ReorderList";
import { Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { Toggle } from "../components/Toggle";
import { TokenAvatar } from "../components/TokenAvatar";
import { Txt } from "../components/Txt";
import {
  assetSubline,
  assetSymbol,
  isAssetHiddenOnActiveNetwork,
  isAssetUnavailableOnActiveNetwork,
  updateAssetNetworkState,
  sortAssets,
  unavailableAssetLabel,
  type WalletAsset
} from "../lib/assets";
import { updateWalletState } from "../lib/storage";
import { useTrackAsset } from "../lib/use-track-asset";
import { useWallet } from "../lib/wallet-context";
import { RADIUS, themed } from "../theme";

export function ManageAssetsScreen() {
  const { state, refresh } = useWallet();
  const styles = useStyles();
  const track = useTrackAsset();
  const [contract, setContract] = useState("");
  const [dragging, setDragging] = useState(false);
  // What the user just did shows at once; the saved state follows.
  const [order, setOrder] = useState<string[] | null>(null);
  const saved = sortAssets(state.watchedAssets);
  const assets = order && order.length === saved.length
    ? order.flatMap((key) => saved.find((asset) => asset.contract === key) ?? [])
    : saved;

  const reorder = async (from: number, to: number) => {
    const contracts = moved(assets.map((asset) => asset.contract), from, to);
    setOrder(contracts);
    await updateWalletState((wallet) => ({
      ...wallet,
      watchedAssets: wallet.watchedAssets.map((asset) => ({ ...asset, order: contracts.indexOf(asset.contract) }))
    }));
    await refresh();
    setOrder(null);
  };

  const addToken = async () => {
    if (await track.add(contract)) setContract("");
  };

  const renderAsset = (asset: WalletAsset) => {
    const missing = isAssetUnavailableOnActiveNetwork(state, asset);
    const shown = !missing && !isAssetHiddenOnActiveNetwork(state, asset);
    const symbol = assetSymbol(asset);
    return (
      <Row
        title={symbol}
        note={missing ? unavailableAssetLabel(state) : assetSubline(asset)}
        lead={<TokenAvatar contract={asset.contract} symbol={symbol} icon={asset.icon} tracked size={32} />}
        end={
          <Toggle
            label={`Show ${symbol}`}
            on={shown}
            disabled={missing}
            onToggle={async () => {
              await updateWalletState((wallet) => updateAssetNetworkState(wallet, asset.contract, { hidden: shown }));
              await refresh();
            }}
          />
        }
      />
    );
  };

  return (
    <Screen scrollEnabled={!dragging}>
      <View style={styles.add}>
        <View style={{ flex: 1 }}>
          <Input {...CODE_INPUT} mono label="Add a token" value={contract} onChangeText={setContract} placeholder="Contract name" onSubmitEditing={() => void addToken()} />
        </View>
        <Button title="Add" variant="secondary" loading={track.busy} disabled={!contract.trim()} onPress={() => void addToken()} />
      </View>
      <FoundTokens />
      <View style={styles.list}>
        <ReorderList
          items={assets}
          keyOf={(asset) => asset.contract}
          nameOf={assetSymbol}
          renderItem={renderAsset}
          onReorder={(from, to) => void reorder(from, to)}
          onDragging={setDragging}
        />
      </View>
      <Txt kind="note" tone="muted">Drag an asset by its handle to move it. The switch shows or hides it on this network.</Txt>
      <AppDialog
        visible={track.missing != null}
        title="Not on this network"
        message={`${state.activeNetworkName ?? "The current network"} has no contract with this name. Add it to your list anyway?`}
        onRequestClose={track.forgetMissing}
        actions={[
          { title: "Cancel", variant: "secondary", onPress: track.forgetMissing },
          { title: "Add anyway", loading: track.busy, onPress: () => void track.addMissing().then(() => setContract("")) }
        ]}
      >
        <Txt kind="mono">{track.missing}</Txt>
      </AppDialog>
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  add: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  list: { overflow: "hidden", borderRadius: RADIUS + 2, borderCurve: "continuous", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.raised }
}));
