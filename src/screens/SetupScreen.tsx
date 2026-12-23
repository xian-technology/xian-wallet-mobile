import React, { useEffect, useState } from "react";
import { BackHandler, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Banner } from "../components/Banner";
import { Button, IconButton } from "../components/Button";
import { Disclosure } from "../components/Disclosure";
import { Input, SECRET_INPUT } from "../components/Input";
import { Enter } from "../components/motion";
import { NetworkFields, networkFromDraft, type NetworkDraft } from "../components/NetworkFields";
import { Phrase } from "../components/Phrase";
import { Group, Row } from "../components/Row";
import { Screen, useInsets } from "../components/Screen";
import { Seal, Watermark } from "../components/Seal";
import { Txt } from "../components/Txt";
import { lightTap } from "../lib/haptics";
import { pickWalletBackup } from "../lib/pick-wallet-backup";
import { parseWalletBackupJson } from "../lib/wallet-backup";
import { useWallet } from "../lib/wallet-context";
import { GUTTER, useColors } from "../theme";

type Form = "create" | "phrase" | "key" | "backup";
type Step = "welcome" | "import" | Form;

const FORMS: Record<Form, { title: string; lead: string; submit: string }> = {
  create: {
    title: "Create wallet",
    lead: "Your password unlocks the wallet on this device. Next you save a recovery phrase that restores it anywhere.",
    submit: "Create wallet"
  },
  phrase: {
    title: "Recovery phrase",
    lead: "Enter the 12 or 24 words in their order, separated by spaces.",
    submit: "Import recovery phrase"
  },
  key: {
    title: "Private key",
    lead: "Brings back this one account. It has no recovery phrase, so keep the key.",
    submit: "Import private key"
  },
  backup: {
    title: "Backup file",
    lead: "Restores accounts, networks and assets from an encrypted backup.",
    submit: "Import backup"
  }
};

/** Applies to new wallets; restored backups keep their password. */
const MIN_PASSWORD_LENGTH = 12;

const LOCAL_NETWORK: NetworkDraft = {
  name: "Local node",
  chainId: "",
  rpcUrl: "http://127.0.0.1:26657",
  dashboardUrl: "http://127.0.0.1:8080",
  allowInsecureHttp: false
};

/** One step of the way to a wallet: it can be left again unless `onBack` is missing. */
function StepPage({ title, lead, onBack, footer, children }: {
  title: string;
  lead: string;
  onBack?: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { top } = useInsets();
  const { bg } = useColors();
  return (
    <View style={{ flex: 1, paddingTop: top, backgroundColor: bg }}>
      <Screen footer={footer}>
        {onBack ? <View style={{ marginLeft: -11 }}><IconButton icon="arrow-left" label="Back" tone="ink" onPress={onBack} /></View> : <View style={{ height: 22 }} />}
        <Enter key={title} style={{ gap: 18 }}>
          <View style={{ gap: 8 }}>
            <Txt kind="display">{title}</Txt>
            <Txt tone="muted">{lead}</Txt>
          </View>
          {children}
        </Enter>
      </Screen>
    </View>
  );
}

function Welcome({ go }: { go: (step: Step) => void }) {
  const { top, bottom } = useInsets();
  const { bg } = useColors();
  return (
    <View style={{ flex: 1, overflow: "hidden", backgroundColor: bg, padding: GUTTER, paddingTop: top + GUTTER, paddingBottom: Math.max(bottom, GUTTER) }}>
      <Watermark size={470} style={{ top: 30, right: -170 }} />
      <View style={{ flex: 1, justifyContent: "center", gap: 14 }}>
        <Enter kind="stamp" style={{ alignSelf: "flex-start", marginBottom: 12 }}><Seal size={84} /></Enter>
        <Enter order={3}><Txt kind="display" style={{ fontSize: 40, lineHeight: 44, letterSpacing: -1.7 }}>Xian Wallet</Txt></Enter>
        <Enter order={4}><Txt tone="muted" style={{ maxWidth: 290 }}>Your keys stay on this device, encrypted with your password.</Txt></Enter>
      </View>
      <Enter order={6} style={{ gap: 10 }}>
        <Button title="Create wallet" onPress={() => go("create")} />
        <Button title="I already have a wallet" variant="secondary" onPress={() => go("import")} />
      </Enter>
    </View>
  );
}

function ImportChoices({ go }: { go: (step: Step) => void }) {
  return (
    <StepPage title="Import wallet" lead="What did you save from your wallet?" onBack={() => go("welcome")}>
      <Group>
        <Row title="Recovery phrase" note="12 or 24 words" icon="list" leads="in" onPress={() => go("phrase")} />
        <Row title="Private key" note="64 characters, one account" icon="key" leads="in" onPress={() => go("key")} />
        <Row title="Backup file" note="The encrypted file this wallet exports" icon="file-text" leads="in" onPress={() => go("backup")} />
      </Group>
    </StepPage>
  );
}

function PhrasePage({ phrase, onDone }: { phrase: string; onDone: (saved: boolean) => void }) {
  const { showToast } = useWallet();
  const [covered, setCovered] = useState(true);
  const copy = async () => {
    lightTap();
    await Clipboard.setStringAsync(phrase);
    showToast("Copied. Other apps can read the clipboard.", "warning");
  };
  return (
    <StepPage
      title="Save your recovery phrase"
      lead="These words are the only way back in if you lose this device or forget your password. Write them down in order and never share them."
      footer={
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button title="Later" variant="secondary" style={{ flex: 1 }} onPress={() => onDone(false)} />
          <Button title="I saved it" disabled={covered} style={{ flex: 1 }} onPress={() => onDone(true)} />
        </View>
      }
    >
      <Phrase phrase={phrase} onUncover={covered ? () => setCovered(false) : undefined} />
      {!covered && <Button title="Copy" icon="copy" variant="ghost" onPress={() => void copy()} />}
    </StepPage>
  );
}

function SetupForm({ form, onBack, onPhrase }: { form: Form; onBack: () => void; onPhrase: (phrase: string) => void }) {
  const { refresh, controller, updatePrefs } = useWallet();
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [secret, setSecret] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [network, setNetwork] = useState(LOCAL_NETWORK);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was wrong is being put right.
  useEffect(() => setError(null), [secret, password, repeated]);
  const text = FORMS[form];
  const isBackup = form === "backup";

  const problem = (): string | null => {
    if (form !== "create" && !secret.trim()) return `Enter your ${text.title.toLowerCase()}.`;
    if (!password) return isBackup ? "Enter the backup password." : "Choose a password.";
    if (isBackup) return null;
    if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
    return password === repeated ? null : "The passwords do not match.";
  };

  const makeWallet = async (wallet: NonNullable<typeof controller>): Promise<string | undefined> => {
    if (isBackup) {
      await wallet.importWalletBackup(parseWalletBackupJson(secret.trim()), password);
      return undefined;
    }
    const { name, ...rest } = networkFromDraft(network);
    const { mnemonic } = await wallet.createWallet({
      password,
      ...rest,
      rpcUrl: rest.rpcUrl || undefined,
      networkName: name || undefined,
      ...(form === "phrase" && { mnemonic: secret.trim() }),
      ...(form === "key" && { privateKey: secret.trim() })
    });
    return mnemonic;
  };

  const submit = async () => {
    if (!controller) return;
    const found = problem();
    setError(found);
    if (found) return;
    setLoading(true);
    try {
      const mnemonic = await makeWallet(controller);
      // Whoever typed the words in has them already.
      const phrase = form === "create" ? mnemonic : undefined;
      // Remembered before the words are shown: the reminder outlives a closed app.
      await updatePrefs({ phraseUnsaved: phrase !== undefined });
      if (phrase) {
        onPhrase(phrase);
      } else {
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The wallet could not be created.");
    } finally {
      setLoading(false);
    }
  };

  const chooseFile = async () => {
    try {
      const file = await pickWalletBackup();
      if (!file) return;
      const json = file.contents.trim();
      if (!json) throw new Error("The file is empty.");
      parseWalletBackupJson(json);
      setSecret(json);
      setFileName(file.name ?? "backup file");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file could not be read.");
      setFileName(null);
    }
  };

  return (
    <StepPage
      title={text.title}
      lead={text.lead}
      onBack={onBack}
      footer={
        <>
          {error && <Banner tone="danger">{error}</Banner>}
          <Button title={text.submit} onPress={() => void submit()} loading={loading} />
        </>
      }
    >
      {form === "phrase" && (
        <Input {...SECRET_INPUT} mono multiline label="Recovery phrase" value={secret} onChangeText={setSecret} placeholder="word word word …" />
      )}
      {form === "key" && (
        <Input {...SECRET_INPUT} mono label="Private key" value={secret} onChangeText={setSecret} placeholder="64 hexadecimal characters" />
      )}
      {isBackup && (
        <>
          <Button title={fileName ?? "Choose backup file"} icon={fileName ? "check" : "folder"} variant="secondary" onPress={() => void chooseFile()} />
          <Input
            {...SECRET_INPUT}
            mono
            multiline
            label="Or paste its contents"
            value={secret}
            onChangeText={(value) => {
              setSecret(value);
              setFileName(null);
            }}
            placeholder={'{"kind":"xian-wallet-backup", …}'}
          />
        </>
      )}
      <Input
        label={isBackup ? "Backup password" : "Password"}
        placeholder={isBackup ? undefined : `At least ${MIN_PASSWORD_LENGTH} characters`}
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />
      {!isBackup && (
        <>
          <Input label="Repeat it" secureTextEntry value={repeated} onChangeText={setRepeated} />
          <Disclosure title="Network settings"><NetworkFields draft={network} onChange={setNetwork} /></Disclosure>
        </>
      )}
    </StepPage>
  );
}

const previousStep = (step: Step): Step => (step === "import" || step === "create" ? "welcome" : "import");

export function SetupScreen() {
  const { refresh, updatePrefs } = useWallet();
  const [step, setStep] = useState<Step>("welcome");
  const [phrase, setPhrase] = useState<string | null>(null);

  useEffect(() => {
    if (step === "welcome" || phrase) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      setStep(previousStep(step));
      return true;
    });
    return () => back.remove();
  }, [phrase, step]);

  if (phrase) {
    return (
      <PhrasePage
        phrase={phrase}
        onDone={async (saved) => {
          if (saved) await updatePrefs({ phraseUnsaved: false });
          await refresh();
        }}
      />
    );
  }
  if (step === "welcome") return <Welcome go={setStep} />;
  if (step === "import") return <ImportChoices go={setStep} />;
  return <SetupForm key={step} form={step} onBack={() => setStep(previousStep(step))} onPhrase={setPhrase} />;
}
