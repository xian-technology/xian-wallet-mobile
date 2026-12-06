import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { colors } from "../theme/colors";
import { useWallet } from "../lib/wallet-context";

import { Button } from "../components/Button";
import type { RootStackScreenProps } from "../navigation/types";

export function ReceiveScreen({ navigation }: RootStackScreenProps<"Receive">) {
  const { state, showToast, controller } = useWallet();
  const [copied, setCopied] = useState(false);
  const [checked, setChecked] = useState<{ key: string; address?: string; error?: string }>();
  const key = JSON.stringify([state.unlocked, state.rpcUrl, state.activeNetworkId, state.publicKey]);

  useFocusEffect(useCallback(() => {
    let current = true;
    setChecked(undefined);
    if (controller && state.unlocked) {
      controller.accountSecurity({ action: "receive" }).then(address => {
        if (current && typeof address === "string" && address === state.publicKey)
          setChecked({ key, address });
      }).catch((error: Error) => {
        if (current) setChecked({ key, error: error.message });
      });
    }
    return () => { current = false; };
  }, [controller, key, state.publicKey, state.unlocked]));

  const address = checked?.key === key ? checked.address : undefined;
  const handleCopy = async () => {
    if (!address || !controller) return;
    try {
      if (await controller.accountSecurity({ action: "receive" }) !== address)
        throw new Error("Wallet changed while checking the receive address.");
      await Clipboard.setStringAsync(address);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Receive address unavailable.", "danger");
      return;
    }
    setCopied(true);
    showToast("Address copied.", "success");
    setTimeout(() => setCopied(false), 2000);
  };

  const privateLink = state.unlocked && <Button title="Receive private XIAN" variant="secondary"
    onPress={() => navigation.navigate("PrivatePayments", { section: "receive" })} />;
  if (!address) {
    const checking = state.unlocked && !(checked?.key === key && checked.error);
    return (
      <View style={[styles.container, styles.emptyState]}>
        {checking ? <ActivityIndicator color={colors.accent} /> : <Feather name="lock" size={32} color={colors.muted} />}
        <Text style={styles.heading}>{checking ? "Checking public address…" : "Public address unavailable"}</Text>
        <Text style={styles.sub}>{!state.unlocked ? "Unlock your wallet to view your receive address." :
          (checked?.key === key && checked.error) || "Verifying your account on the selected network."}</Text>
        {privateLink}
      </View>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Public address</Text>
      <Text style={styles.sub}>Share your address to receive tokens.</Text>

      <View style={styles.qrContainer}>
        <QRCode
          value={address}
          size={200}
          backgroundColor={colors.fg}
          color={colors.bg0}
        />
      </View>

      <TouchableOpacity style={styles.addressBox} onPress={handleCopy} activeOpacity={0.7}>
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={styles.addressRow}>
            {[0, 1, 2, 3].map((col) => {
              const i = row * 4 + col;
              const chunk = address.slice(i * 4, i * 4 + 4);
              return (
                <Text
                  key={col}
                  style={[styles.addressChunk, i % 2 === 0 ? styles.chunkBright : styles.chunkDim]}
                >
                  {chunk}
                </Text>
              );
            })}
          </View>
        ))}
      </TouchableOpacity>

      <TouchableOpacity style={styles.copyBtn} onPress={handleCopy}>
        <Text style={styles.copyText}>
          {copied ? "Copied!" : "Copy Address"}
        </Text>
      </TouchableOpacity>
      {privateLink}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg0 },
  container: {
    flexGrow: 1,
    backgroundColor: colors.bg0,
    padding: 24,
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
  },
  emptyState: {
    gap: 12,
  },
  heading: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.fg,
  },
  sub: {
    fontSize: 14,
    color: colors.muted,
  },
  qrContainer: {
    padding: 16,
    backgroundColor: colors.fg,
    borderRadius: 16,
  },
  addressBox: {
    backgroundColor: colors.bg2,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 6,
  },
  addressRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
  },
  addressChunk: {
    fontFamily: "monospace",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 1,
  },
  chunkBright: {
    color: colors.fg,
  },
  chunkDim: {
    color: colors.muted,
  },
  copyBtn: {
    backgroundColor: colors.accentSoft,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
  },
  copyText: {
    color: colors.accent,
    fontWeight: "600",
    fontSize: 14,
  },
});
