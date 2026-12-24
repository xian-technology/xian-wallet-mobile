import React, { useState } from "react";
import { Pressable, RefreshControl, View } from "react-native";
import { AddressChip } from "../components/Address";
import { Amount } from "../components/Amount";
import { Empty } from "../components/Banner";
import { TextButton } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { Enter } from "../components/motion";
import { Group, Row, RowIcon } from "../components/Row";
import { Screen } from "../components/Screen";
import { Watermark } from "../components/Seal";
import { SwipeableRow } from "../components/SwipeableRow";
import { TokenAvatar } from "../components/TokenAvatar";
import { Txt } from "../components/Txt";
import {
  assetSubline,
  assetSymbol,
  hiddenAssetCount,
  unavailableAssetCount,
  updateAssetNetworkState,
  visibleAssetsForActiveNetwork
} from "../lib/assets";
import { formatBalance } from "../lib/format";
import { lightTap, mediumTap } from "../lib/haptics";
import { updateWalletState } from "../lib/storage";
import { useFiatBalance } from "../lib/use-fiat-balance";
import { useDexAvailability } from "../lib/use-dex-availability";
import type { NetworkStatus } from "../lib/use-network-status";
import { useWallet } from "../lib/wallet-context";
import type { HomeTabScreenProps } from "../navigation/types";
import { GUTTER, RADIUS, themed, useColors } from "../theme";

const NATIVE = "currency";
const NATIVE_DECIMALS = 8;

const NETWORK_NOTICES: Partial<Record<NetworkStatus, { title: string; note: string }>> = {
  unreachable: { title: "The network cannot be reached", note: "Balances may be missing or out of date." },
  mismatch: { title: "This node runs a different chain", note: "Check it before you approve anything." }
};

interface ActionTileProps {
  icon: IconName;
  label: string;
  showLabel: boolean;
  onPress: () => void;
  /** Why the action cannot be taken now. */
  blocked?: string;
}

function ActionTile({ icon, label, showLabel, onPress, blocked }: ActionTileProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={blocked}
      accessibilityState={{ disabled: blocked !== undefined }}
      disabled={blocked !== undefined}
      onPress={() => {
        lightTap();
        onPress();
      }}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, blocked !== undefined && styles.blocked]}
    >
      <Icon name={icon} size={20} color={colors.ink} />
      {showLabel && <Txt kind="label" numberOfLines={1}>{label}</Txt>}
    </Pressable>
  );
}

export function HomeScreen({ navigation }: HomeTabScreenProps<"Home">) {
  const { state, prefs, networkStatus, accountProfile, checkNetwork, refresh, refreshBalances, showToast } = useWallet();
  const colors = useColors();
  const styles = useStyles();
  const dex = useDexAvailability();
  const { fiat, currency, toggle: toggleFiat } = useFiatBalance();
  const [refreshing, setRefreshing] = useState(false);

  const assets = visibleAssetsForActiveNetwork(state);
  const native = state.watchedAssets.find((asset) => asset.contract === NATIVE);
  const balance = state.assetBalances[NATIVE];
  const amount = fiat ?? {
    value: state.balancesLoading && balance == null ? "…" : formatBalance(balance, native?.decimals ?? NATIVE_DECIMALS),
    unit: "XIAN"
  };
  const hidden = hiddenAssetCount(state);
  const missing = unavailableAssetCount(state);
  const leftOut = [hidden > 0 && `${hidden} hidden`, missing > 0 && `${missing} not on this network`].filter(Boolean).join(", ");

  const reload = async () => {
    setRefreshing(true);
    try {
      await refresh();
      await Promise.all([refreshBalances(), dex.recheck(), checkNetwork()]);
    } finally {
      setRefreshing(false);
    }
  };

  const hide = async (contract: string) => {
    mediumTap();
    await updateWalletState((wallet) => updateAssetNetworkState(wallet, contract, { hidden: true }));
    await refresh();
    showToast("Hidden. Manage assets brings it back.", "info");
  };

  const showLabel = !prefs.hideQuickActionLabels;
  const actions = (
    <View style={styles.actions}>
      <ActionTile icon="arrow-up" label="Send" showLabel={showLabel} onPress={() => navigation.navigate("Send")} />
      <ActionTile icon="arrow-down" label="Receive" showLabel={showLabel} onPress={() => navigation.navigate("Receive")} />
      <ActionTile
        icon="repeat"
        label="Swap"
        showLabel={showLabel}
        blocked={dex.status === "available" ? undefined : dex.status === "checking" ? "Checking for a DEX" : dex.reason ?? "There is no DEX on this network yet"}
        onPress={() => navigation.navigate("Trade")}
      />
      <ActionTile icon="shield" label="Private" showLabel={showLabel} onPress={() => navigation.navigate("PrivatePayments", { section: "manage" })} />
    </View>
  );
  const notice = NETWORK_NOTICES[networkStatus];
  const actionsAtBottom = prefs.quickActionsPosition === "bottom";

  return (
    <Screen
      footer={actionsAtBottom ? actions : undefined}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={colors.muted} colors={[colors.ink]} progressBackgroundColor={colors.raised} />}
    >
      <View style={styles.hero}>
        <Watermark size={250} style={styles.watermark} />
        <Enter key={`${state.publicKey}:${balance}`} style={styles.balance}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${amount.value} ${amount.unit}`}
            accessibilityHint={`Shows it in ${fiat ? "XIAN" : currency}`}
            hitSlop={8}
            onPress={() => {
              lightTap();
              void toggleFiat();
            }}
          >
            <Amount kind="hero" {...amount} />
          </Pressable>
        </Enter>
        <AddressChip address={state.publicKey ?? ""} profile={accountProfile} onPress={() => navigation.navigate("Receive")} />
      </View>

      {!actionsAtBottom && actions}

      {notice && (
        <Group tone="warningSoft">
          <Row
            {...notice}
            lead={<RowIcon name="alert-triangle" tone="warning" background="bg" />}
            leads="in"
            onPress={() => navigation.navigate("Networks")}
          />
        </Group>
      )}

      {prefs.phraseUnsaved && (
        <Group tone="sealSoft">
          <Row
            title="Save your recovery phrase"
            note="The only way back after a lost device."
            lead={<RowIcon name="edit-3" tone="sealText" background="bg" />}
            leads="in"
            onPress={() => navigation.navigate("RecoveryPhrase")}
          />
        </Group>
      )}

      <Group title="Assets" end={<TextButton title="Manage" onPress={() => navigation.navigate("ManageAssets")} />}>
        {assets.length === 0 && (
          <Empty icon="layers" title="No assets here">Every asset is hidden or missing on this network.</Empty>
        )}
        {assets.map((asset) => {
          const symbol = assetSymbol(asset);
          return (
            <SwipeableRow
              key={asset.contract}
              onSwipeLeft={() => navigation.navigate("Send", { token: asset.contract })}
              onSwipeRight={() => void hide(asset.contract)}
            >
              <Row
                title={symbol}
                note={assetSubline(asset)}
                lead={<TokenAvatar contract={asset.contract} symbol={symbol} icon={asset.icon} tracked />}
                end={
                  <Amount
                    kind="title"
                    value={state.balancesLoading ? "…" : formatBalance(state.assetBalances[asset.contract], asset.decimals)}
                    style={styles.rowAmount}
                  />
                }
                onPress={() => navigation.navigate("TokenDetail", { contract: asset.contract })}
              />
            </SwipeableRow>
          );
        })}
      </Group>
      {leftOut !== "" && <Txt kind="note" tone="muted" center>{leftOut}</Txt>}
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  hero: { alignItems: "center", gap: 14, paddingTop: 26, paddingBottom: 16, marginHorizontal: -GUTTER, paddingHorizontal: GUTTER },
  watermark: { top: -34, right: -58 },
  balance: { maxWidth: "100%" },
  actions: { flexDirection: "row", gap: 9 },
  action: {
    flex: 1,
    alignItems: "center",
    gap: 7,
    paddingVertical: 14,
    borderRadius: RADIUS + 2,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.raised
  },
  pressed: { backgroundColor: colors.sunken },
  blocked: { opacity: 0.4 },
  rowAmount: { flexShrink: 1, maxWidth: "48%", textAlign: "right" }
}));
