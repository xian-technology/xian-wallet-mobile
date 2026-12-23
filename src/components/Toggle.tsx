import React from "react";
import { Switch } from "react-native";
import { lightTap } from "../lib/haptics";
import { PAPER, useColors } from "../theme";

interface ToggleProps {
  label: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export function Toggle({ label, on, disabled, onToggle }: ToggleProps) {
  const colors = useColors();
  return (
    <Switch
      accessibilityLabel={label}
      value={on}
      disabled={disabled}
      onValueChange={() => {
        lightTap();
        onToggle();
      }}
      // iOS always draws a white thumb: ink would hide it in the dark.
      trackColor={{ true: colors.ok, false: colors.line2 }}
      ios_backgroundColor={colors.line2}
      thumbColor={PAPER}
      // A switch puts itself at the top of its row otherwise.
      style={{ alignSelf: "center" }}
    />
  );
}
