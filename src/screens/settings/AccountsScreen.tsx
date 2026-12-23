import React, { useState } from "react";
import { AccountRow } from "../../components/AccountSwitcher";
import { AppDialog, ConfirmDialog } from "../../components/AppDialog";
import { IconButton } from "../../components/Button";
import { Input } from "../../components/Input";
import { Group, Row } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { Txt } from "../../components/Txt";
import { useTask } from "../../lib/use-task";
import { useWallet, type WalletAccount } from "../../lib/wallet-context";

export function AccountsScreen() {
  const { state, controller, refresh } = useWallet();
  const { busy, run } = useTask();
  const [renaming, setRenaming] = useState<WalletAccount | null>(null);
  const [removing, setRemoving] = useState<WalletAccount | null>(null);

  const change = (work: (wallet: NonNullable<typeof controller>) => Promise<void>, done: string) =>
    run(async () => {
      if (!controller) return;
      await work(controller);
      await refresh();
    }, done);

  const rename = async () => {
    const name = renaming?.name.trim();
    if (renaming && name && await change((wallet) => wallet.renameAccount(renaming.index, name), "Account renamed.")) {
      setRenaming(null);
    }
  };

  const remove = async () => {
    if (removing && await change((wallet) => wallet.removeAccount(removing.index), "Account removed.")) {
      setRemoving(null);
    }
  };

  return (
    <Screen>
      <Group>
        {state.accounts.map((account) => (
          <AccountRow
            key={account.index}
            account={account}
            disabled={busy}
            selected={account.index === state.activeAccountIndex}
            onPress={() => {
              if (account.index !== state.activeAccountIndex) {
                void change((wallet) => wallet.switchAccount(account.index), `Using ${account.name}.`);
              }
            }}
            actions={
              <>
                <IconButton icon="edit-2" label={`Rename ${account.name}`} onPress={() => setRenaming(account)} />
                {account.index !== 0 && <IconButton icon="trash-2" label={`Remove ${account.name}`} onPress={() => setRemoving(account)} />}
              </>
            }
          />
        ))}
      </Group>
      {state.seedSource === "mnemonic" && (
        <Group>
          <Row title="Add account" icon="plus" disabled={busy} onPress={() => void change((wallet) => wallet.addAccount(), "Account added.")} />
        </Group>
      )}
      <Txt kind="note" tone="muted">
        {state.seedSource === "mnemonic"
          ? "Every account comes from your recovery phrase and has its own address."
          : "This wallet was made from a private key, so it holds this one account."}
      </Txt>

      <AppDialog
        visible={renaming != null}
        title="Rename account"
        onRequestClose={() => setRenaming(null)}
        actions={[
          { title: "Cancel", variant: "secondary", onPress: () => setRenaming(null) },
          { title: "Save", loading: busy, disabled: !renaming?.name.trim(), onPress: () => void rename() }
        ]}
      >
        <Input
          label="Name"
          autoFocus
          maxLength={40}
          value={renaming?.name ?? ""}
          onChangeText={(name) => setRenaming((account) => account && { ...account, name })}
          onSubmitEditing={() => void rename()}
        />
      </AppDialog>
      <ConfirmDialog
        visible={removing != null}
        title={`Remove ${removing?.name ?? "account"}?`}
        message="Your recovery phrase can bring this account back. If it has hybrid keys, keep their master backup too."
        confirmTitle="Remove"
        loading={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}
