import React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View, type RefreshControlProps } from "react-native";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";
import { HeaderHeightContext } from "@react-navigation/elements";
import { SafeAreaInsetsContext, type EdgeInsets } from "react-native-safe-area-context";
import { GUTTER, themed } from "../theme";
import { Seal } from "./Seal";
import { Pulse } from "./motion";
import { Txt } from "./Txt";

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The room the system's bars need. */
export function useInsets(): EdgeInsets {
  return React.useContext(SafeAreaInsetsContext) ?? NO_INSETS;
}

interface ScreenProps {
  children: React.ReactNode;
  /** The way on: stays in reach however long the page is. */
  footer?: React.ReactNode;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  scrollEnabled?: boolean;
  scrollRef?: React.Ref<ScrollView>;
}

export function Screen({ children, footer, refreshControl, scrollEnabled, scrollRef }: ScreenProps) {
  const styles = useStyles();
  const insets = useInsets();
  const tabBarHeight = React.useContext(BottomTabBarHeightContext) ?? 0;
  const headerHeight = React.useContext(HeaderHeightContext) ?? 0;
  // A tab bar already keeps the page clear of the system's gesture bar.
  const bottom = tabBarHeight > 0 ? 0 : insets.bottom;
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: footer ? GUTTER : GUTTER + bottom }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        refreshControl={refreshControl}
        scrollEnabled={scrollEnabled}
      >
        {children}
      </ScrollView>
      {footer && <View style={[styles.footer, { paddingBottom: Math.max(bottom, 14) }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

/** Nothing to do but wait: the seal breathes until the work is done. */
export function Working({ label }: { label?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.working} accessibilityLiveRegion="polite">
      <Pulse><Seal size={68} /></Pulse>
      {label && <Txt kind="title">{label}</Txt>}
    </View>
  );
}

const useStyles = themed((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, gap: 18, padding: GUTTER },
  footer: { gap: 10, paddingTop: 12, paddingHorizontal: GUTTER, backgroundColor: colors.bg },
  working: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, backgroundColor: colors.bg }
}));
