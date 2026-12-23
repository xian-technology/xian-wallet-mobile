import React, { useEffect, useState, useCallback } from "react";
import { Pressable, View } from "react-native";
import { themed, useColors } from "../theme";
import { useWallet } from "../lib/wallet-context";
import { lightTap } from "../lib/haptics";
import { Txt } from "./Txt";

export function NetworkBadge() {
  const colors = useColors();
  const styles = useStyles();
  const { state, rpc, refresh, refreshBalances, showToast } = useWallet();
  const [status, setStatus] = useState<"checking" | "online" | "offline">("checking");

  const checkStatus = useCallback(async () => {
    setStatus("checking");
    try {
      const chainId = await Promise.race([
        rpc.getChainId(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 3000)
        ),
      ]);
      const found = chainId ? "online" : "offline";
      setStatus(found);
      return found;
    } catch {
      setStatus("offline");
      return "offline";
    }
  }, [rpc]);

  useEffect(() => {
    checkStatus();
    const interval = setInterval(checkStatus, 30000);
    return () => clearInterval(interval);
  }, [checkStatus]);

  const dotColor =
    status === "online" ? colors.ok :
    status === "offline" ? colors.danger :
    colors.warning;

  const handlePress = async () => {
    lightTap();
    showToast("Refreshing…", "info");
    const found = await checkStatus();
    await refresh();
    await refreshBalances();
    showToast(found === "online" ? "Connected." : "Node unreachable.", found === "online" ? "success" : "warning");
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${state.activeNetworkName ?? "Network"}, ${status}. Refresh`}
      onPress={handlePress}
      style={styles.badge}
    >
      <View style={[styles.dot, { backgroundColor: dotColor }]} />
      <Txt kind="label" tone="ink2" numberOfLines={1}>{state.activeNetworkName ?? "Network"}</Txt>
    </Pressable>
  );
}

const useStyles = themed((colors) => ({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    maxWidth: 170,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line
  },
  dot: { width: 7, height: 7, borderRadius: 4 }
}));
