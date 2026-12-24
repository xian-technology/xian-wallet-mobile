import React from "react";
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from "react-native";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";
import { HeaderHeightContext } from "@react-navigation/elements";
import { SafeAreaInsetsContext, type EdgeInsets } from "react-native-safe-area-context";
import { successTap } from "../lib/haptics";
import { GUTTER, themed, useColors } from "../theme";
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
  /** What pulling the page down does; the phone vibrates when it is done. */
  onRefresh?: () => Promise<unknown>;
  scrollEnabled?: boolean;
  scrollRef?: React.Ref<ScrollView>;
}

export function Screen({ children, footer, onRefresh, scrollEnabled, scrollRef }: ScreenProps) {
  const styles = useStyles();
  const colors = useColors();
  const [refreshing, setRefreshing] = React.useState(false);
  const insets = useInsets();
  const tabBarHeight = React.useContext(BottomTabBarHeightContext) ?? 0;
  const headerHeight = React.useContext(HeaderHeightContext) ?? 0;
  // A tab bar already keeps the page clear of the system's gesture bar.
  const bottom = tabBarHeight > 0 ? 0 : insets.bottom;
  const refresh = onRefresh && (async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
      successTap();
    }
  });
  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: footer ? GUTTER : GUTTER + bottom }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        refreshControl={refresh && <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} colors={[colors.ink]} progressBackgroundColor={colors.raised} />}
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
