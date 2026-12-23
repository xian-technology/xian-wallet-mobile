import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { AddressBlock } from "../components/Address";
import { Empty } from "../components/Banner";
import { Button } from "../components/Button";
import { Enter } from "../components/motion";
import { Group, Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { Txt } from "../components/Txt";
import { lightTap } from "../lib/haptics";
import { useWallet } from "../lib/wallet-context";
import type { RootStackScreenProps } from "../navigation/types";
import { INK, PAPER, themed, useColors } from "../theme";

export function ReceiveScreen({ navigation }: RootStackScreenProps<"Receive">) {
  const { state, accountProfile, showToast, controller } = useWallet();
  const colors = useColors();
  const styles = useStyles();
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
    lightTap();
    try {
      if (await controller.accountSecurity({ action: "receive" }) !== address)
        throw new Error("Wallet changed while checking the receive address.");
      await Clipboard.setStringAsync(address);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Receive address unavailable.", "danger");
      return;
    }
    showToast("Address copied.", "success");
  };

  const more = (byName: boolean) => state.unlocked && (
    <Group>
      {byName && (
        <Row
          title={accountProfile?.name ?? "Get paid by name"}
          note={accountProfile?.name ? "Others can pay you by this name" : "Instead of by your address"}
          icon="tag"
          leads="in"
          onPress={() => navigation.navigate("Names")}
        />
      )}
      <Row
        title="Receive privately"
        note="With an invoice you use once"
        icon="shield"
        leads="in"
        onPress={() => navigation.navigate("PrivatePayments", { section: "receive" })}
      />
    </Group>
  );

  if (!address) {
    const error = checked?.key === key ? checked.error : undefined;
    return (
      <Screen>
        <View style={styles.center}>
          {state.unlocked && !error ? (
            <>
              <ActivityIndicator color={colors.muted} />
              <Txt tone="muted">Checking your address…</Txt>
            </>
          ) : (
            <Empty icon="lock" title="Address unavailable">
              {state.unlocked ? error! : "Unlock your wallet to see your address."}
            </Empty>
          )}
        </View>
        {more(false)}
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Copy address" icon="copy" onPress={() => void handleCopy()} />}>
      <Enter style={styles.center}>
        <View style={styles.qr}>
          <QRCode value={address} size={208} backgroundColor={PAPER} color={INK} />
        </View>
        <Txt kind="heading">Your Xian address</Txt>
        <AddressBlock address={address} onPress={() => void handleCopy()} />
      </Enter>
      {more(true)}
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14 },
  qr: { padding: 18, marginBottom: 8, borderRadius: 24, borderCurve: "continuous", borderWidth: 1, borderColor: colors.line, backgroundColor: PAPER }
}));
