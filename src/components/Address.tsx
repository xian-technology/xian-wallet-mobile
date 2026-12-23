import React from "react";
import { Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { themed, useColors } from "../theme";
import { AccountSeal } from "./Seal";
import { Txt } from "./Txt";

export function shortAddress(address: string): string {
  return address.length > 18 ? `${address.slice(0, 8)}…${address.slice(-6)}` : address;
}

/** The whole address in groups of four, so it can be compared by eye. */
export function AddressBlock({ address, onPress }: { address: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Copy address ${address}`} onPress={onPress} style={styles.block}>
      {(address.match(/.{1,4}/g) ?? []).map((group, index) => (
        <Txt key={index} kind="mono" tone={index % 2 === 0 ? "ink" : "muted"} style={styles.group}>{group}</Txt>
      ))}
    </Pressable>
  );
}

/** An account in one line: its seal and the ends of its address. */
export function AddressChip({ address, onPress }: { address: string; onPress?: () => void }) {
  const styles = useStyles();
  const { muted } = useColors();
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={onPress && "Show my address"} disabled={!onPress} onPress={onPress} style={styles.chip}>
      <AccountSeal address={address} size={22} />
      <Txt kind="mono" tone="ink2">{shortAddress(address)}</Txt>
      {onPress && <Feather name="maximize" size={13} color={muted} />}
    </Pressable>
  );
}

const useStyles = themed((colors) => ({
  block: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", width: 232 },
  group: { width: 58, textAlign: "center", fontSize: 15, lineHeight: 26, letterSpacing: 0.4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
    paddingLeft: 7,
    paddingRight: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.raised
  }
}));
