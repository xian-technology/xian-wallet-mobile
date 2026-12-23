import React, { useState } from "react";
import { Pressable, useWindowDimensions } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useTask } from "../lib/use-task";
import { useWallet, type WalletAccount } from "../lib/wallet-context";
import { useColors } from "../theme";
import { shortAddress } from "./Address";
import { Icon } from "./Icon";
import { Group, Row, type RowProps } from "./Row";
import { AccountSeal } from "./Seal";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export function AccountRow({ account, image, ...row }: { account: WalletAccount; image?: string | null } & Pick<RowProps, "onPress" | "actions" | "disabled" | "selected">) {
  return (
    <Row {...row} title={account.name} note={shortAddress(account.publicKey)} noteMono lead={<AccountSeal address={account.publicKey} image={image} />} />
  );
}

/** Whose wallet this is, and the way to the other accounts. */
export function AccountSwitcher() {
  const { state, accountProfile, controller, refresh } = useWallet();
  const navigation = useNavigation();
  const colors = useColors();
  const { width } = useWindowDimensions();
  const { busy, run } = useTask();
  const [open, setOpen] = useState(false);
  const active = state.accounts.find((account) => account.index === state.activeAccountIndex);
  if (!active) return null;

  const change = (index: number) =>
    run(async () => {
      if (index !== state.activeAccountIndex) {
        await controller?.switchAccount(index);
        await refresh();
      }
      setOpen(false);
    });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${active.name}. Change account`}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={{ flexDirection: "row", alignItems: "center", gap: 9 }}
      >
        <AccountSeal address={active.publicKey} image={accountProfile?.image} size={30} />
        <Txt kind="title" numberOfLines={1} style={{ maxWidth: width * 0.39 }}>{active.name}</Txt>
        <Icon name="chevron-down" size={16} color={colors.muted} />
      </Pressable>
      <Sheet visible={open} title="Accounts" onClose={() => setOpen(false)}>
        <Group>
          {state.accounts.map((account) => (
            <AccountRow
              key={account.index}
              account={account}
              image={account.publicKey === accountProfile?.account ? accountProfile.image : null}
              selected={account.index === state.activeAccountIndex}
              disabled={busy}
              onPress={() => void change(account.index)}
            />
          ))}
        </Group>
        <Group>
          <Row
            title="Manage accounts"
            icon="users"
            leads="in"
            onPress={() => {
              setOpen(false);
              navigation.navigate("Accounts");
            }}
          />
        </Group>
      </Sheet>
    </>
  );
}
