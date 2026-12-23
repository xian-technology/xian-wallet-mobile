import React from "react";
import { ActivityIndicator, Animated, Keyboard, Pressable, type StyleProp, type ViewStyle } from "react-native";
import { PAPER, themed, useColors } from "../theme";
import { Icon, type IconName } from "./Icon";
import { usePressScale } from "./motion";
import { Txt } from "./Txt";

export interface ButtonProps {
  title: string;
  onPress: () => void;
  /** `sign` is for what the account's key signs; nothing else is red. */
  variant?: "primary" | "sign" | "secondary" | "ghost" | "danger";
  icon?: IconName;
  small?: boolean;
  loading?: boolean;
  disabled?: boolean;
  /** For a password that is typed again when it was wrong. Every other button ends typing. */
  keepsKeyboard?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  title,
  onPress,
  variant = "primary",
  icon,
  small = false,
  loading = false,
  disabled = false,
  keepsKeyboard = false,
  style
}: ButtonProps) {
  const colors = useColors();
  const styles = useStyles();
  const press = usePressScale();
  const inactive = disabled || loading;
  const text = {
    primary: colors.bg,
    sign: PAPER,
    secondary: colors.ink,
    ghost: colors.ink2,
    danger: colors.bg
  }[variant];

  return (
    <Animated.View style={[press.style, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled: inactive, busy: loading }}
        onPress={() => {
          if (!keepsKeyboard) Keyboard.dismiss();
          onPress();
        }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        disabled={inactive}
        style={({ pressed }) => [
          styles.base,
          styles[variant],
          small && styles.small,
          disabled && !loading && styles.disabled,
          pressed && styles.pressed
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={text} />
        ) : (
          <>
            {icon && <Icon name={icon} size={small ? 14 : 17} color={text} />}
            <Txt kind={small ? "label" : "title"} numberOfLines={1} adjustsFontSizeToFit style={{ color: text }}>
              {title}
            </Txt>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

const useStyles = themed((colors) => ({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 20,
    borderRadius: 999,
    borderCurve: "continuous"
  },
  small: { minHeight: 36, paddingHorizontal: 14 },
  primary: { backgroundColor: colors.ink },
  sign: { backgroundColor: colors.seal },
  secondary: { borderWidth: 1, borderColor: colors.line2 },
  ghost: {},
  danger: { backgroundColor: colors.danger },
  disabled: { opacity: 0.38 },
  pressed: { opacity: 0.85 }
}));

interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: "muted" | "ink" | "danger";
  disabled?: boolean;
}

/** A button of only an icon: the label is what a screen reader says. */
export function IconButton({ icon, label, onPress, tone = "muted", disabled }: IconButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.4 : 1,
        backgroundColor: pressed ? colors.line : "transparent"
      })}
    >
      <Icon name={icon} size={19} color={colors[tone]} />
    </Pressable>
  );
}

/** A quiet way to act within a line of text. */
export function TextButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={10}>
      <Txt kind="label" style={{ textDecorationLine: "underline" }}>
        {title}
      </Txt>
    </Pressable>
  );
}
