import React from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { themed } from "../theme";
import { IconButton } from "./Button";
import { Enter } from "./motion";
import { useInsets } from "./Screen";
import { Txt } from "./Txt";

interface SheetProps {
  visible: boolean;
  title: string;
  message?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** Left out while the sheet must not be dismissed. */
  onClose?: () => void;
}

/** Comes up from below for a choice or a question about the page behind it. */
export function Sheet({ visible, title, message, children, footer, onClose }: SheetProps) {
  const styles = useStyles();
  const { bottom } = useInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.frame} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no" onPress={onClose} />
        <Enter style={styles.lift}>
          <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(bottom, 18) }]}>
            <View style={styles.head}>
              <Txt kind="heading" style={styles.title}>{title}</Txt>
              {!footer && onClose && <IconButton icon="x" label="Close" onPress={onClose} />}
            </View>
            {message ? <Txt tone="muted">{message}</Txt> : null}
            {children ? (
              <ScrollView style={styles.content} contentContainerStyle={styles.contentInner} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>
            ) : null}
            {footer}
          </View>
        </Enter>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = themed((colors) => ({
  frame: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scrim },
  lift: { maxHeight: "86%", flexShrink: 1 },
  sheet: {
    flexShrink: 1,
    gap: 14,
    paddingTop: 18,
    paddingHorizontal: 18,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderCurve: "continuous",
    backgroundColor: colors.bg
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 32 },
  title: { flex: 1 },
  content: { flexGrow: 0, flexShrink: 1 },
  contentInner: { gap: 14 }
}));
