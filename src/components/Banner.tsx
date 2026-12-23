import React from "react";
import { View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { RADIUS, useColors } from "../theme";
import type { FeatherName } from "./Button";
import { Txt } from "./Txt";

export type Tone = "ok" | "warning" | "danger" | "muted";

const ICONS: Record<Tone, FeatherName> = {
  ok: "check-circle",
  warning: "alert-triangle",
  danger: "alert-circle",
  muted: "info"
};

const BACKGROUNDS = { ok: "okSoft", warning: "warningSoft", danger: "dangerSoft", muted: "sunken" } as const;

/** Says what the user should know before going on. Problems are read out at once. */
export function Banner({ tone, children, action, testID }: { tone: Tone; children: string; action?: React.ReactNode; testID?: string }) {
  const colors = useColors();
  return (
    <View testID={testID} style={{ gap: 12, padding: 14, borderRadius: RADIUS, borderCurve: "continuous", backgroundColor: colors[BACKGROUNDS[tone]] }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Feather name={ICONS[tone]} size={16} color={colors[tone]} style={{ marginTop: 1 }} />
        <Txt
          kind="note"
          accessibilityRole={tone === "muted" ? undefined : "alert"}
          accessibilityLiveRegion={tone === "muted" ? undefined : "polite"}
          style={{ flex: 1 }}
        >
          {children}
        </Txt>
      </View>
      {action}
    </View>
  );
}

/** A state in one word. */
export function Pill({ tone, children }: { tone: Tone; children: string }) {
  const colors = useColors();
  return (
    <View style={{ paddingVertical: 3, paddingHorizontal: 9, borderRadius: 999, backgroundColor: colors[BACKGROUNDS[tone]] }}>
      <Txt kind="label" tone={tone} style={{ fontSize: 12, lineHeight: 16 }}>{children}</Txt>
    </View>
  );
}

/** What a list shows when it has nothing to show, and what would fill it. */
export function Empty({ icon, title, children }: { icon: FeatherName; title: string; children: string }) {
  const colors = useColors();
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 36, paddingHorizontal: 24 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, marginBottom: 6, alignItems: "center", justifyContent: "center", backgroundColor: colors.sunken }}>
        <Feather name={icon} size={22} color={colors.muted} />
      </View>
      <Txt kind="title" center>{title}</Txt>
      <Txt kind="note" tone="muted" center>{children}</Txt>
    </View>
  );
}

/** The one thing a page is about, large at its top. */
export function Statement({ lead, title, note, children }: { lead?: React.ReactNode; title: string; note?: string; children?: React.ReactNode }) {
  return (
    <View style={{ alignItems: "center", gap: 6, paddingVertical: 14 }}>
      {lead && <View style={{ marginBottom: 8 }}>{lead}</View>}
      <Txt kind="display" center adjustsFontSizeToFit numberOfLines={2}>{title}</Txt>
      {note ? <Txt tone="muted" center>{note}</Txt> : null}
      {children}
    </View>
  );
}
