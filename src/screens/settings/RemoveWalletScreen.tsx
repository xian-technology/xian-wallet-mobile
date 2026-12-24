import React from "react";
import { Banner } from "../../components/Banner";
import { Button } from "../../components/Button";
import { Screen } from "../../components/Screen";
import { removeWallet } from "../../lib/remove-wallet";
import { useTask } from "../../lib/use-task";
import { useWallet } from "../../lib/wallet-context";
import type { RootStackScreenProps } from "../../navigation/types";

export function RemoveWalletScreen({ navigation }: RootStackScreenProps<"RemoveWallet">) {
  const { state, controller, prefs, refresh } = useWallet();
  const { busy, run } = useTask();
  const way = state.seedSource === "mnemonic" ? "recovery phrase" : "private key";
  return (
    <Screen
      footer={
        <>
          <Button
            title="Remove wallet"
            variant="danger"
            loading={busy}
            onPress={() => void run(async () => {
              await removeWallet(controller);
              await refresh();
            })}
          />
          <Button title="Cancel" variant="ghost" disabled={busy} onPress={navigation.goBack} />
        </>
      }
    >
      <Banner tone="danger">{`This deletes the wallet and all its accounts from this device. A backup file brings them back. Your ${way} does too, except for hybrid accounts and private XIAN.`}</Banner>
      {prefs.phraseUnsaved && (
        <Banner
          tone="warning"
          action={<Button title="Save it now" variant="secondary" small onPress={() => navigation.replace("RecoveryPhrase")} />}
        >
          You have not saved your recovery phrase yet.
        </Banner>
      )}
    </Screen>
  );
}
