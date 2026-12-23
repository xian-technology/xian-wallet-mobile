import React from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { themed, useColors } from "../theme";
import type { NetworkStatus } from "../lib/use-network-status";
import { useWallet } from "../lib/wallet-context";
import { lightTap } from "../lib/haptics";
import { Txt } from "./Txt";

const LOOKS: Record<NetworkStatus, { spoken: string; color: "ok" | "warning" | "danger"; found: string; tone: "success" | "warning" }> = {
  checking: { spoken: "checking", color: "warning", found: "Checking…", tone: "warning" },
  ready: { spoken: "online", color: "ok", found: "Connected.", tone: "success" },
  unreachable: { spoken: "offline", color: "danger", found: "Node unreachable.", tone: "warning" },
  mismatch: { spoken: "wrong chain", color: "danger", found: "This node runs a different chain.", tone: "warning" }
};

export function NetworkBadge() {
  const colors = useColors();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { state, networkStatus, checkNetwork, refresh, refreshBalances, showToast } = useWallet();
  const { spoken, color } = LOOKS[networkStatus];

  const handlePress = async () => {
    lightTap();
    showToast("Refreshing…", "info");
    const status = LOOKS[await checkNetwork()];
    await refresh();
    await refreshBalances();
    showToast(status.found, status.tone);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${state.activeNetworkName ?? "Network"}, ${spoken}. Refresh`}
      onPress={handlePress}
      style={[styles.badge, { maxWidth: width * 0.35 }]}
    >
      <View style={[styles.dot, { backgroundColor: colors[color] }]} />
      <Txt kind="label" tone="ink2" numberOfLines={1}>{state.activeNetworkName ?? "Network"}</Txt>
    </Pressable>
  );
}

const useStyles = themed((colors) => ({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line
  },
  dot: { width: 7, height: 7, borderRadius: 4 }
}));
