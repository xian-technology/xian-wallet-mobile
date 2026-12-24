import React, { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import Constants from "expo-constants";
import { Button } from "../components/Button";
import { Group, Row, ToggleRow } from "../components/Row";
import { Screen } from "../components/Screen";
import { Seal } from "../components/Seal";
import { Txt } from "../components/Txt";
import { WalletConnectLicense } from "../components/WalletConnectLicense";
import { getBiometricStatus, type BiometricStatus } from "../lib/biometrics";
import { useTask } from "../lib/use-task";
import { useWallet } from "../lib/wallet-context";
import type { HomeTabScreenProps } from "../navigation/types";
import { THEME_LABELS } from "./settings/AppearanceScreen";
import { autoLockLabel } from "./settings/AutoLockScreen";

const DOCS_URL = "https://docs.xian.technology/tools/xian-wallet-mobile";

const UNKNOWN_BIOMETRICS: BiometricStatus = {
  available: false,
  enrolled: false,
  label: "Biometric",
  reason: "Could not be checked on this device."
};

function BiometricRow() {
  const { controller } = useWallet();
  const { busy, run } = useTask();
  const [status, setStatus] = useState<BiometricStatus | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!controller) return;
    let current = true;
    Promise.all([getBiometricStatus(), controller.isBiometricUnlockEnabled()])
      .then(([found, on]) => {
        if (!current) return;
        setStatus(found);
        setEnabled(on);
      })
      .catch(() => {
        if (current) setStatus(UNKNOWN_BIOMETRICS);
      });
    return () => { current = false; };
  }, [controller]);

  if (!status) {
    return <Row title="Biometric unlock" note="Checking this device…" icon="user-check" disabled />;
  }
  const toggle = () =>
    run(async () => {
      await (enabled ? controller?.disableBiometricUnlock() : controller?.enableBiometricUnlock());
      setEnabled(!enabled);
    }, `${status.label} unlock ${enabled ? "off" : "on"}.`);
  return (
    <ToggleRow
      title={`${status.label} unlock`}
      note={status.available ? "Instead of your password" : status.reason}
      icon="user-check"
      on={enabled}
      // What is on can always be switched off.
      disabled={busy || (!status.available && !enabled)}
      onToggle={() => void toggle()}
    />
  );
}

export function SettingsScreen({ navigation }: HomeTabScreenProps<"Settings">) {
  const { state, controller, refresh, prefs, accountProfile } = useWallet();
  const { busy, run } = useTask();
  const explorer = state.dashboardUrl?.replace(/\/+$/, "");
  const count = (items: unknown[]) => (items.length > 0 ? String(items.length) : undefined);

  const lock = () =>
    run(async () => {
      await controller?.lock();
      await refresh();
    });

  return (
    <Screen>
      <Group title="Wallet">
        <Row title="Accounts" icon="users" value={count(state.accounts)} leads="in" onPress={() => navigation.navigate("Accounts")} />
        <Row title="Names" icon="tag" value={accountProfile?.name ?? undefined} leads="in" onPress={() => navigation.navigate("Names")} />
        <Row title="Contacts" icon="book" value={count(state.contacts)} leads="in" onPress={() => navigation.navigate("Contacts")} />
        <Row title="Private XIAN" icon="shield" leads="in" onPress={() => navigation.navigate("PrivatePayments", { section: "manage" })} />
      </Group>
      <Group title="Backup">
        {state.seedSource === "mnemonic" && (
          <Row
            title="Recovery phrase"
            icon="list"
            attention={prefs.phraseUnsaved ? "Not saved yet" : undefined}
            leads="in"
            onPress={() => navigation.navigate("RecoveryPhrase")}
          />
        )}
        <Row title="Private key" icon="key" leads="in" onPress={() => navigation.navigate("PrivateKey")} />
        <Row title="Encrypted backup" icon="file-text" leads="in" onPress={() => navigation.navigate("Backup")} />
      </Group>
      <Group title="Security">
        <BiometricRow />
        <Row title="Auto-lock" icon="clock" value={autoLockLabel(prefs.autoLockMinutes)} leads="in" onPress={() => navigation.navigate("AutoLock")} />
        <Row title="Hybrid account keys" icon="lock" leads="in" onPress={() => navigation.navigate("HybridKeys")} />
      </Group>
      <Group title="Network">
        <Row title="Networks" icon="server" value={state.activeNetworkName} leads="in" onPress={() => navigation.navigate("Networks")} />
        {explorer && <Row title="Block explorer" icon="globe" leads="out" onPress={() => void Linking.openURL(explorer)} />}
      </Group>
      <Group title="Preferences">
        <Row title="Appearance" icon="droplet" value={THEME_LABELS[prefs.theme]} leads="in" onPress={() => navigation.navigate("Appearance")} />
        <Row title="Currency" icon="dollar-sign" value={prefs.fiatCurrency} leads="in" onPress={() => navigation.navigate("Currency")} />
      </Group>
      <Group title="About">
        <Row title="Help and guides" icon="book-open" leads="out" onPress={() => void Linking.openURL(DOCS_URL)} />
        <WalletConnectLicense />
      </Group>
      <View style={{ gap: 4 }}>
        <Button title="Lock wallet" icon="lock" variant="secondary" loading={busy} onPress={() => void lock()} />
        <Button title="Remove wallet" variant="ghost" onPress={() => navigation.navigate("RemoveWallet")} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <Seal size={18} />
        <Txt kind="note" tone="muted">{`Xian Wallet ${Constants.expoConfig?.version ?? ""}`}</Txt>
      </View>
    </Screen>
  );
}
