import React, { useEffect, useState } from "react";
import { Animated, Linking, Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { fonts, RADIUS, themed, useColors } from "../theme";
import type { ToastAction, ToastIcon, ToastTone } from "../lib/wallet-context";
import type { FeatherName } from "./Button";
import { EASE, motionTime } from "./motion";
import { useInsets } from "./Screen";
import { Txt } from "./Txt";

interface ToastProps {
  message: string;
  tone?: ToastTone;
  detail?: string;
  action?: ToastAction;
  icon?: ToastIcon;
  onDismiss: () => void;
  duration?: number;
}

const ICONS: Record<Exclude<ToastIcon, "none">, FeatherName> = {
  success: "check-circle",
  danger: "x-circle",
  warning: "alert-triangle",
  info: "info"
};

/** Comes down at the top, clear of the buttons at the bottom of every page. */
export function Toast({ message, tone = "info", detail, action, icon = tone, onDismiss, duration = action ? 6000 : 3000 }: ToastProps) {
  const colors = useColors();
  const styles = useStyles();
  const { top } = useInsets();
  const [shown] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const slide = (toValue: number) =>
      Animated.timing(shown, { toValue, duration: motionTime(260), easing: EASE, useNativeDriver: true });
    shown.setValue(0);
    slide(1).start();
    const timer = setTimeout(() => slide(0).start(onDismiss), duration);
    return () => clearTimeout(timer);
  }, [shown, onDismiss, duration, message, tone, detail, action?.label, action?.url, icon]);

  const iconColor = { success: colors.ok, danger: colors.danger, warning: colors.warning, info: colors.ink }[tone];

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        {
          top: top + 6,
          opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }]
        }
      ]}
    >
      <Pressable accessibilityHint="Dismisses this message" onPress={onDismiss} style={styles.inner}>
        {icon !== "none" && <Feather name={ICONS[icon]} size={18} color={iconColor} style={styles.icon} />}
        <View style={styles.text}>
          <Txt kind="label">{message}</Txt>
          {detail ? <Txt kind="note" tone="muted" numberOfLines={1}>{detail}</Txt> : null}
          {action ? (
            <Txt kind="note" accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(action.url)}>
              {action.label}
            </Txt>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const useStyles = themed((colors) => ({
  toast: {
    position: "absolute",
    left: 14,
    right: 14,
    zIndex: 100,
    borderRadius: RADIUS + 2,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.raised,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 8
  },
  inner: { flexDirection: "row", gap: 11, paddingVertical: 14, paddingHorizontal: 15 },
  icon: { marginTop: 0.5 },
  text: { flex: 1, minWidth: 0, gap: 3 },
  link: { fontFamily: fonts.semiBold, textDecorationLine: "underline" }
}));
