import React, { useState } from "react";
import { View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { AccountOperation, TransactionSubmission } from "@xian-tech/client";
import { Banner, type Tone } from "../../components/Banner";
import { Button } from "../../components/Button";
import { Disclosure } from "../../components/Disclosure";
import { CODE_INPUT, Input } from "../../components/Input";
import { Group, Row } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { Txt } from "../../components/Txt";
import { pickWalletBackup } from "../../lib/pick-wallet-backup";
import { useWallet, type WalletContextValue } from "../../lib/wallet-context";
import { themed } from "../../theme";

type Action = Parameters<NonNullable<WalletContextValue["controller"]>["accountSecurity"]>[0]["action"];
type ActionResult = string | ({
  ready?: boolean;
  sender?: string;
  status?: string;
  message?: string;
} & Partial<Pick<TransactionSubmission, "submitted" | "admission" | "finalized">>);

const MAX_BACKUP_BYTES = 100_000;

const OPERATIONS: Record<AccountOperation, { title: string; note: string; replacesKeys: boolean }> = {
  create: { title: "Create a new hybrid account", note: "With its own address", replacesKeys: false },
  enroll: { title: "Upgrade this account", note: "On networks that support it", replacesKeys: false },
  rotate: { title: "Replace the keys", note: "Needs the current master backup", replacesKeys: true },
  recover: { title: "Recover the account", note: "Needs the master backup", replacesKeys: true }
};

/** The share sheet gets its own copy, which does not outlive it. */
async function shareMasterBackup(contents: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("File export is unavailable on this device.");
  }
  const file = new File(Paths.cache, `xian-account-master-${crypto.randomUUID()}.json`);
  file.create({ overwrite: false });
  try {
    file.write(contents);
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Save master backup" });
  } finally {
    if (file.exists) file.delete();
  }
}

function resultText(action: Action, result: Exclude<ActionResult, string>): { tone: Tone; text: string } {
  if (result.status) {
    return { tone: "muted", text: `Account status: ${result.status}` };
  }
  if (action !== "submit" && action !== "retry") {
    return { tone: "ok", text: "Backup step complete." };
  }
  if (!result.finalized && (result.submitted === false || result.admission === "rejected")) {
    return { tone: "danger", text: `Submission rejected: ${result.message ?? "Check the account or archive the failed attempt."}` };
  }
  return { tone: "warning", text: "Submitted. Check the confirmed account before you use the new keys, and keep the old and the new backup until then." };
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.step}>
      <View style={styles.number}><Txt kind="label" tone="bg">{number}</Txt></View>
      <View style={styles.body}>
        <Txt kind="heading">{title}</Txt>
        {children}
      </View>
    </View>
  );
}

/**
 * Hybrid (post-quantum) account keys: four steps in their order, and what comes
 * after them folded away. Opening the saved file again is the proof of having
 * the backup; no checkbox can replace it.
 */
export function HybridKeysScreen() {
  const { state, controller, refresh } = useWallet();
  const [operation, setOperation] = useState<AccountOperation>("create");
  const [sender, setSender] = useState(state.publicKey ?? "");
  const [password, setPassword] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [outcome, setOutcome] = useState<{ tone: Tone; text: string } | null>(null);

  const perform = async (action: Action) => {
    if (!controller) return;
    const opensCurrent = action === "restore" || (action === "begin" && OPERATIONS[operation].replacesKeys);
    const file = opensCurrent || action === "verify" ? await pickWalletBackup(MAX_BACKUP_BYTES) : undefined;
    if (file === null) return;
    const result = (await controller.accountSecurity({
      action,
      operation: action === "begin" ? operation : undefined,
      sender,
      password: opensCurrent ? oldPassword : password,
      file: file?.contents
    })) as ActionResult;
    if (typeof result === "string") {
      await shareMasterBackup(result);
      setOutcome({ tone: "muted", text: "Save the file, then open it again in step 3." });
      return;
    }
    if (result.sender) setSender(result.sender);
    if (result.ready) setReady(true);
    setOutcome(resultText(action, result));
    if (action === "restore") setOldPassword("");
    if (action === "restore" || action === "activate") await refresh();
  };

  const run = async (action: Action) => {
    if (busy) return;
    setBusy(action);
    setOutcome(null);
    if (action === "begin" || action === "verify" || action === "submit") setReady(false);
    try {
      await perform(action);
    } catch (error) {
      setOutcome({ tone: "danger", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const button = (title: string, action: Action, sign = false) => (
    <Button
      title={title}
      variant={sign ? "sign" : "secondary"}
      loading={busy === action}
      disabled={busy !== null || (sign && !ready)}
      onPress={() => void run(action)}
    />
  );

  return (
    <Screen footer={outcome && <Banner tone={outcome.tone}>{outcome.text}</Banner>}>
      <Txt tone="muted">
        Protect an account with a second, quantum-resistant key. Its keys live in a master backup that you keep offline.
      </Txt>

      <Step number={1} title="Prepare new keys">
        <Group>
          {(Object.keys(OPERATIONS) as AccountOperation[]).map((key) => (
            <Row
              key={key}
              title={OPERATIONS[key].title}
              note={OPERATIONS[key].note}
              selected={operation === key}
              onPress={() => setOperation(key)}
            />
          ))}
        </Group>
        <Input {...CODE_INPUT} mono label="Account address" value={sender} onChangeText={setSender} />
        {OPERATIONS[operation].replacesKeys && (
          <Input label="Password of the current backup" value={oldPassword} onChangeText={setOldPassword} secureTextEntry />
        )}
        {button(OPERATIONS[operation].replacesKeys ? "Choose current backup" : "Prepare keys", "begin")}
      </Step>

      <Step number={2} title="Save the master backup">
        <Input label="New backup password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 12 characters" />
        {button("Save master backup", "export")}
        <Txt kind="note" tone="muted">It can spend and recover the account. Keep the file offline and its password somewhere else.</Txt>
      </Step>

      <Step number={3} title="Check that it opens">
        {button("Open the saved file", "verify")}
      </Step>

      <Step number={4} title="Submit to the network">
        {button("Submit", "submit", true)}
        <Txt kind="note" tone="muted">
          On networks with fees the new address needs XIAN first. Keep old and new backups until the change is confirmed.
        </Txt>
      </Step>

      <Disclosure title="After submitting">
        {button("Check confirmed account", "status")}
        {button("Use confirmed account", "activate")}
        {button("Send saved transaction again", "retry")}
        {button("Archive failed attempt", "archive")}
        <Txt kind="note" tone="muted">
          Archiving does not cancel a transaction that was already sent. Its keys stay in this wallet in case it is confirmed later.
        </Txt>
      </Disclosure>

      <Disclosure title="Restore on this device">
        <Txt kind="note" tone="muted">
          Connect to the account’s network first, then open its master backup, or an active credential file to restore spending only.
        </Txt>
        <Input label="Password of that backup" value={oldPassword} onChangeText={setOldPassword} secureTextEntry />
        {button("Restore master backup", "restore")}
      </Disclosure>
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  step: { flexDirection: "row", gap: 14 },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  body: { flex: 1, minWidth: 0, gap: 13, paddingTop: 2, paddingBottom: 14 }
}));
