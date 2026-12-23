import React from "react";
import { Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { lightTap } from "../lib/haptics";
import { RADIUS, themed, useColors, type Colors } from "../theme";
import type { FeatherName } from "./Button";
import { Toggle } from "./Toggle";
import { Txt } from "./Txt";

export function RowIcon({ name, tone = "ink2", background = "sunken" }: {
  name: FeatherName;
  tone?: keyof Colors;
  background?: keyof Colors;
}) {
  const colors = useColors();
  return (
    <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors[background] }}>
      <Feather name={name} size={17} color={colors[tone]} />
    </View>
  );
}

export interface RowProps {
  title: string;
  note?: string;
  noteMono?: boolean;
  /** Lines the note may take; an address that matters is shown in full. */
  noteLines?: number;
  icon?: FeatherName;
  lead?: React.ReactNode;
  value?: string;
  /** Said in the warning colour in place of the value. */
  attention?: string;
  end?: React.ReactNode;
  /** Buttons of their own: beside the pressable row, or a screen reader could not reach them. */
  actions?: React.ReactNode;
  /** Where a press leads: deeper into the app, or out of it. */
  leads?: "in" | "out";
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}

const LEADS: Record<NonNullable<RowProps["leads"]>, FeatherName> = { in: "chevron-right", out: "external-link" };

/** One line of a list: every list in the wallet is made of these. */
export function Row({
  title, note, noteMono, noteLines = 1, icon, lead, value, attention, end, actions, leads, selected, disabled, onPress, onLongPress
}: RowProps) {
  const colors = useColors();
  const styles = useStyles();
  const side = attention ?? value;
  const content = (
    <>
      {lead ?? (icon && <RowIcon name={icon} />)}
      <View style={styles.text}>
        <Txt kind="title" numberOfLines={1}>{title}</Txt>
        {note ? <Txt kind={noteMono ? "mono" : "note"} tone="muted" numberOfLines={noteLines}>{note}</Txt> : null}
      </View>
      {side ? <Txt kind="note" tone={attention ? "warning" : "muted"} numberOfLines={1} style={styles.value}>{side}</Txt> : null}
      {end}
      {selected && <Feather name="check" size={19} color={colors.seal} />}
      {leads && <Feather name={LEADS[leads]} size={leads === "in" ? 18 : 15} color={colors.muted} />}
    </>
  );
  if (!onPress) {
    return <View style={[styles.row, disabled && styles.disabled]}>{content}</View>;
  }
  const pressable = (
    <Pressable
      accessibilityRole={leads === "out" ? "link" : "button"}
      accessibilityState={{ disabled: disabled === true, ...(selected === undefined ? {} : { selected }) }}
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={() => {
        lightTap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled, actions !== undefined && styles.beside]}
    >
      {content}
    </Pressable>
  );
  if (!actions) return pressable;
  return <View style={styles.withActions}>{pressable}<View style={styles.actions}>{actions}</View></View>;
}

interface ToggleRowProps extends Pick<RowProps, "title" | "note" | "icon" | "disabled"> {
  on: boolean;
  onToggle: () => void;
}

export function ToggleRow({ on, onToggle, ...row }: ToggleRowProps) {
  return <Row {...row} noteLines={2} end={<Toggle label={row.title} on={on} disabled={row.disabled} onToggle={onToggle} />} />;
}

interface GroupProps {
  title?: string;
  end?: React.ReactNode;
  /** Marks a group the user should look at first. */
  tone?: "raised" | "warningSoft" | "sealSoft";
  children: React.ReactNode;
}

/** Rows that belong together, ruled apart. */
export function Group({ title, end, tone = "raised", children }: GroupProps) {
  const colors = useColors();
  const styles = useStyles();
  const rows = React.Children.toArray(children);
  if (rows.length === 0) return null;
  return (
    <View style={styles.group}>
      {(title || end) && (
        <View style={styles.head}>
          <Txt kind="label" tone="muted" accessibilityRole="header">{title}</Txt>
          {end}
        </View>
      )}
      <View style={[styles.rows, { backgroundColor: colors[tone] }, tone !== "raised" && styles.plain]}>
        {rows.map((row, index) => (
          <View key={index} style={index > 0 && styles.ruled}>{row}</View>
        ))}
      </View>
    </View>
  );
}

const useStyles = themed((colors) => ({
  group: { gap: 8 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  rows: { overflow: "hidden", borderRadius: RADIUS + 2, borderCurve: "continuous", borderWidth: 1, borderColor: colors.line },
  plain: { borderColor: "transparent" },
  ruled: { borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 10, paddingHorizontal: 14 },
  withActions: { flexDirection: "row", alignItems: "center" },
  beside: { flex: 1, minWidth: 0, paddingRight: 6 },
  actions: { flexDirection: "row", paddingRight: 6 },
  pressed: { backgroundColor: colors.line },
  disabled: { opacity: 0.5 },
  text: { flex: 1, minWidth: 0, gap: 1 },
  value: { flexShrink: 1, maxWidth: "45%" }
}));
