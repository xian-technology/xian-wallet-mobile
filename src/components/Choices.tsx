import React from "react";
import { Pressable, View } from "react-native";
import { lightTap } from "../lib/haptics";
import { themed } from "../theme";
import { Txt } from "./Txt";

interface ChoicesProps<T extends string | number> {
  label: string;
  options: readonly T[];
  value: T;
  format: (option: T) => string;
  onChange: (option: T) => void;
  mono?: boolean;
}

/** One of a few short values. */
export function Choices<T extends string | number>({ label, options, value, format, onChange, mono }: ChoicesProps<T>) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="label" tone="ink2">{label}</Txt>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.options}>
        {options.map((option) => {
          const chosen = option === value;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              onPress={() => {
                lightTap();
                onChange(option);
              }}
              style={[styles.option, chosen && styles.chosen]}
            >
              <Txt kind={mono ? "mono" : "label"} tone={chosen ? "bg" : "ink2"}>{format(option)}</Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = themed((colors) => ({
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { minHeight: 38, justifyContent: "center", paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, borderColor: colors.line2 },
  chosen: { borderColor: colors.ink, backgroundColor: colors.ink }
}));
