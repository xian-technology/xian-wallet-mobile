import React, { useCallback, useState } from "react";
import { View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { Banner } from "../../components/Banner";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { Phrase } from "../../components/Phrase";
import { Screen } from "../../components/Screen";
import { Txt } from "../../components/Txt";
import { lightTap } from "../../lib/haptics";
import { useWallet } from "../../lib/wallet-context";
import { RADIUS, useColors } from "../../theme";

interface SecretPageProps {
  warning: string;
  submit: string;
  reveal: (password: string) => Promise<string>;
  children: (secret: string) => React.ReactNode;
  doneTitle: string;
  onDone?: () => Promise<void>;
}

/** Asks for the password, shows a secret, and forgets it when the page is left. */
function SecretPage({ warning, submit, reveal, children, doneTitle, onDone }: SecretPageProps) {
  const { showToast } = useWallet();
  const navigation = useNavigation();
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => () => setSecret(null), []));

  const show = async () => {
    setBusy(true);
    try {
      setSecret(await reveal(password));
      setWrong(false);
    } catch {
      setWrong(true);
    } finally {
      setPassword("");
      setBusy(false);
    }
  };

  const copy = async (value: string) => {
    lightTap();
    await Clipboard.setStringAsync(value);
    showToast("Copied. Other apps can read the clipboard.", "warning");
  };

  if (secret === null) {
    return (
      <Screen footer={<Button title={submit} keepsKeyboard loading={busy} disabled={!password} onPress={() => void show()} />}>
        <Banner tone="warning">{warning}</Banner>
        <Input label="Password" secureTextEntry autoFocus value={password} onChangeText={setPassword} onSubmitEditing={() => void show()} />
        {wrong && <Banner tone="danger">That password is not right.</Banner>}
      </Screen>
    );
  }
  return (
    <Screen
      footer={
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button title="Copy" icon="copy" variant="secondary" style={{ flex: 1 }} onPress={() => void copy(secret)} />
          <Button
            title={doneTitle}
            style={{ flex: 1 }}
            onPress={async () => {
              await onDone?.();
              navigation.goBack();
            }}
          />
        </View>
      }
    >
      {children(secret)}
      <Txt kind="note" tone="muted">Write it down and keep it offline. Never share it.</Txt>
    </Screen>
  );
}

function useController() {
  const { controller } = useWallet();
  return () => {
    if (!controller) throw new Error("The wallet is not ready.");
    return controller;
  };
}

export function RecoveryPhraseScreen() {
  const { updatePrefs } = useWallet();
  const controller = useController();
  return (
    <SecretPage
      warning="Whoever has these words controls every account in this wallet. Make sure nobody can see your screen."
      submit="Show recovery phrase"
      reveal={async (password) => controller().revealMnemonic(password)}
      doneTitle="I saved it"
      onDone={() => updatePrefs({ phraseUnsaved: false })}
    >
      {(phrase) => <Phrase phrase={phrase} />}
    </SecretPage>
  );
}

export function PrivateKeyScreen() {
  const controller = useController();
  const colors = useColors();
  return (
    <SecretPage
      warning="Whoever has this key controls the account you are using now. Make sure nobody can see your screen."
      submit="Show private key"
      reveal={async (password) => controller().revealPrivateKey(password)}
      doneTitle="Done"
    >
      {(key) => (
        <View style={{ padding: 18, borderRadius: RADIUS, backgroundColor: colors.sunken }}>
          <Txt kind="mono" style={{ fontSize: 16, lineHeight: 26 }}>{key}</Txt>
        </View>
      )}
    </SecretPage>
  );
}
