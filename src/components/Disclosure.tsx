import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useColors } from "../theme";
import { Enter } from "./motion";
import { Txt } from "./Txt";

/** Folds away what most people do not need. */
export function Disclosure({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const colors = useColors();
  return (
    <View style={{ gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 }}
      >
        <Feather name={open ? "chevron-down" : "chevron-right"} size={17} color={colors.muted} />
        <Txt kind="label" tone="ink2">{title}</Txt>
      </Pressable>
      {open && <Enter style={{ gap: 16 }}>{children}</Enter>}
    </View>
  );
}
