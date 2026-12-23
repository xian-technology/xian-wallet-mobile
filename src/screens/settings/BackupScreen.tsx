import React, { useState } from "react";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { AppDialog } from "../../components/AppDialog";
import { Banner } from "../../components/Banner";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Disclosure } from "../../components/Disclosure";
import { Input, SECRET_INPUT } from "../../components/Input";
import { Screen } from "../../components/Screen";
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from "../../lib/new-password";
import { pickWalletBackup } from "../../lib/pick-wallet-backup";
import { useTask } from "../../lib/use-task";
import { parseWalletBackupJson } from "../../lib/wallet-backup";
import { useWallet } from "../../lib/wallet-context";

/** The share sheet gets its own copy, which does not outlive it. */
async function shareBackup(contents: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("This device cannot share files. Copy the backup instead.");
  }
  const file = new File(Paths.cache, `xian-wallet-backup-${new Date().toISOString().slice(0, 10)}.json`);
  file.create({ overwrite: true, intermediates: true });
  try {
    file.write(contents);
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "Save wallet backup" });
  } finally {
    if (file.exists) file.delete();
  }
}

export function BackupScreen() {
  const { controller, refresh, updatePrefs, showToast } = useWallet();
  const exporting = useTask();
  const importing = useTask();
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [backup, setBackup] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; json: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);

  const makeBackup = () =>
    exporting.run(async () => {
      if (!controller) return;
      const problem = newPasswordProblem(newPassword, repeated);
      if (problem) throw new Error(problem);
      setBackup(JSON.stringify(await controller.exportWallet(newPassword), null, 2));
      setNewPassword("");
      setRepeated("");
    });

  const chooseFile = () =>
    importing.run(async () => {
      const picked = await pickWalletBackup();
      if (!picked) return;
      const json = picked.contents.trim();
      parseWalletBackupJson(json);
      setFile({ name: picked.name ?? "Backup file", json });
    });

  const replaceWallet = async () => {
    const replaced = await importing.run(async () => {
      if (!controller || !file) return;
      await controller.importWalletBackup(parseWalletBackupJson(file.json.trim()), password);
      await updatePrefs({ phraseUnsaved: false });
      await refresh();
    }, "Wallet imported.");
    setConfirming(false);
    if (replaced) {
      setFile(null);
      setPassword("");
    }
  };

  return (
    <Screen>
      <Card title="Export" subtitle="Saves accounts, networks and assets to a file that only this password opens. Contacts are not included.">
        <Input label="Backup password" placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`} secureTextEntry value={newPassword} onChangeText={setNewPassword} />
        <Input label="Repeat it" secureTextEntry value={repeated} onChangeText={setRepeated} />
        <Button title="Export backup" loading={exporting.busy} disabled={!newPassword} onPress={() => void makeBackup()} />
        {backup && (
          <>
            <Banner tone="ok">Your backup is ready. Keep the file and its password in different places.</Banner>
            <Button title="Save file" icon="share" onPress={() => void exporting.run(() => shareBackup(backup))} />
            <Button
              title="Copy"
              icon="copy"
              variant="secondary"
              onPress={() => void Clipboard.setStringAsync(backup).then(() => showToast("Encrypted backup copied.", "success"))}
            />
          </>
        )}
      </Card>
      <Card title="Import" subtitle="Replaces this wallet with the one in the file.">
        <Button title={file?.name ?? "Choose backup file"} icon={file ? "check" : "folder"} variant="secondary" onPress={() => void chooseFile()} />
        <Disclosure title="Paste the contents instead">
          <Input
            {...SECRET_INPUT}
            mono
            multiline
            label="Backup contents"
            value={file?.json ?? ""}
            onChangeText={(json) => setFile(json ? { name: "Pasted backup", json } : null)}
          />
        </Disclosure>
        <Input label="Password of that backup" secureTextEntry value={password} onChangeText={setPassword} />
        <Button title="Import backup" variant="secondary" loading={importing.busy} disabled={!file || !password} onPress={() => setConfirming(true)} />
      </Card>
      <AppDialog
        visible={confirming}
        title="Replace this wallet?"
        message="The accounts on this device are replaced by those in the backup. Without their recovery phrase or a backup of their own they are gone."
        onRequestClose={importing.busy ? undefined : () => setConfirming(false)}
        actions={[
          { title: "Cancel", variant: "secondary", disabled: importing.busy, onPress: () => setConfirming(false) },
          { title: "Replace", variant: "danger", loading: importing.busy, onPress: () => void replaceWallet() }
        ]}
      />
    </Screen>
  );
}
