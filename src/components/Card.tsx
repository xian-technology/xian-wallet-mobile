import React from "react";
import { Pressable, View } from "react-native";
import { RADIUS, themed, type Colors } from "../theme";
import { Txt } from "./Txt";

interface CardProps {
  title?: string;
  subtitle?: string;
  children?: React.ReactNode;
}

export function Card({ title, subtitle, children }: CardProps) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {title && <Txt kind="title" accessibilityRole="header">{title}</Txt>}
      {subtitle && <Txt kind="note" tone="muted" style={styles.subtitle}>{subtitle}</Txt>}
      {children}
    </View>
  );
}

interface FactProps {
  label: string;
  value: string;
  mono?: boolean;
  tone?: keyof Colors;
  /** Shows the start and the end on one line; without it the value is shown in full. */
  short?: boolean;
  onPress?: () => void;
  /** A small picture before the value. */
  lead?: React.ReactNode;
}

/** A name and its value, as in a receipt. */
export function Fact({ label, value, mono, tone, short, onPress, lead }: FactProps) {
  const styles = useStyles();
  const line = (
    <View style={styles.fact}>
      <Txt kind="note" tone="muted" style={styles.label}>{label}</Txt>
      {lead && <View style={styles.lead}>{lead}</View>}
      <Txt
        kind={mono ? "mono" : "label"}
        tone={tone}
        numberOfLines={short ? 1 : undefined}
        ellipsizeMode="middle"
        style={[styles.value, onPress && styles.link]}
      >
        {value}
      </Txt>
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{line}</Pressable> : line;
}

const useStyles = themed((colors) => ({
  card: {
    gap: 12,
    padding: 16,
    borderRadius: RADIUS + 2,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.raised
  },
  subtitle: { marginTop: -8 },
  fact: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16, paddingVertical: 2 },
  label: { flexShrink: 0, maxWidth: "45%" },
  lead: { marginLeft: "auto", marginRight: -8 },
  value: { flexShrink: 1, textAlign: "right" },
  link: { textDecorationLine: "underline" }
}));
