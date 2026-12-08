import React, { useState } from "react";
import { Text, View } from "react-native";
import { pickWalletBackup } from "../lib/pick-wallet-backup";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Card } from "./Card";
import { Input } from "./Input";
import { Button } from "./Button";
import { useWallet } from "../lib/wallet-context";
import { colors } from "../theme/colors";
import type { AccountKeyRole, AccountOperation, TransactionSubmission } from "@xian-tech/client";

/** File re-import is the proof of backup possession, not a confirmation checkbox. */
export function AccountSecurity() {
  const { state, controller, refresh } = useWallet();
  const [sender, setSender] = useState(state.publicKey ?? "");
  const [password, setPassword] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  type InputArgs = Parameters<NonNullable<typeof controller>["accountSecurity"]>[0];
  const run = async (
    action: InputArgs["action"],
    role?: AccountKeyRole,
    operation?: AccountOperation
  ) => {
    if (!controller || busy) return;
    setBusy(true);
    if (["begin", "verify", "submit"].includes(action)) setReady(false);
    try {
      const needsCurrentCredential = action === "restore" ||
        (action === "begin" && (operation === "rotate" || operation === "recover"));
      const backupFile = needsCurrentCredential || action === "verify" ? await pickWalletBackup(100000) : undefined;
      if (backupFile === null) return;
      const result = (await controller.accountSecurity({
        action,
        role,
        operation,
        sender,
        password: needsCurrentCredential ? oldPassword : password,
        file: backupFile?.contents
      })) as
        | string
        | {
            ready?: boolean;
            sender?: string;
            status?: string;
            message?: string;
          } & Partial<Pick<TransactionSubmission, "submitted" | "admission" | "finalized">>;
      if (typeof result === "string") {
        if (!(await Sharing.isAvailableAsync()))
          throw new Error("File export is unavailable on this device.");
        const backupFile = new File(Paths.cache, `xian-account-master-${crypto.randomUUID()}.json`);
        backupFile.create({ overwrite: false });
        try {
          backupFile.write(result);
          await Sharing.shareAsync(backupFile.uri, {
            mimeType: "application/json",
            dialogTitle: "Save master backup"
          });
          setMessage("Save the file, then reopen and verify it below.");
        } finally {
          if (backupFile.exists) backupFile.delete();
        }
      } else {
        if (result.sender) setSender(result.sender);
        if (result.ready) setReady(true);
        setMessage(
          result.status
            ? `Account status: ${result.status}`
            : action === "submit" || action === "retry"
              ? !result.finalized && (result.submitted === false || result.admission === "rejected")
                ? `Submission rejected: ${result.message ?? "Check status or archive the failed attempt."}`
                : "Submission attempted. Check the committed account before using the new keys. Keep the previous and replacement backups until commitment is confirmed."
              : "Backup step complete."
        );
        if (action === "restore" || action === "activate") await refresh();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const button = (
    title: string,
    action: InputArgs["action"],
    role?: AccountKeyRole,
    operation?: AccountOperation
  ) => (
    <Button
      key={title}
      title={title}
      variant="secondary"
      disabled={busy}
      onPress={() => {
        void run(action, role, operation);
      }}
    />
  );
  return (
    <Card
      title="Hybrid account security"
      subtitle="Create a new hybrid address or upgrade an existing account."
    >
      <View style={{ gap: 12 }}>
        <Text style={{ color: colors.fg }}>
          Save your encrypted master backup offline and keep its password separately. It restores
          spending and recovery. Reopen it before submitting. Both rotation and recovery require
          your current recovery credential. Fund the new native address
          for registration on metered networks.
        </Text>
        <Input
          label="Account address"
          value={sender}
          onChangeText={setSender}
          autoCapitalize="none"
        />
        <Input
          label="Current backup password"
          value={oldPassword}
          onChangeText={setOldPassword}
          secureTextEntry
        />
        {button("Create native hybrid account", "begin", undefined, "create")}
        {button("Prepare enrollment", "begin", undefined, "enroll")}
        {button("Open current backup and prepare key replacement", "begin", undefined, "rotate")}
        {button("Open master backup and prepare recovery", "begin", undefined, "recover")}
        <Input
          label="New master backup password (at least 12 characters)"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />
        {button("Save master backup", "export")}
        {button("Reopen and verify master backup", "verify")}
        <Button
          title="Submit verified transition"
          disabled={busy || !ready}
          onPress={() => {
            void run("submit");
          }}
        />
        {button("Check committed account", "status")}
        {button("Retry saved transaction", "retry")}
        {button("Archive failed attempt (retain its keys)", "archive")}
        <Text style={{ color: colors.fg }}>
          Archiving does not cancel a broadcast. Its keys stay encrypted in the wallet in case it
          commits later.
        </Text>
        {button("Use confirmed account", "activate")}
        {button("Restore master backup", "restore")}
        <Text style={{ color: colors.fg }}>
          On a new device, create a local wallet, connect to the original chain and restore the
          master file here. An encrypted active credential can restore spending access.
          Recovery creates one replacement master backup; save and verify it before submitting.
        </Text>
        <Text accessibilityLiveRegion="polite" style={{ color: colors.fg }}>
          {message}
        </Text>
      </View>
    </Card>
  );
}
