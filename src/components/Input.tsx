import React, { useState } from "react";
import { TextInput, View, type TextInputProps } from "react-native";
import { textStyles, themed, useColors, useScheme } from "../theme";
import { IconButton } from "./Button";
import { Txt } from "./Txt";

/** A typed phrase or key must not reach the keyboard's dictionary, spelling service or autofill. */
export const SECRET_INPUT = {
  autoCapitalize: "none", autoComplete: "off", autoCorrect: false, spellCheck: false
} as const satisfies TextInputProps;

/** Names a machine reads: addresses, contracts, URLs. */
export const CODE_INPUT = { autoCapitalize: "none", autoCorrect: false } as const satisfies TextInputProps;

// No line height: iOS would set single-line text off its middle, or cut a larger one.
const { lineHeight: _, ...MONO } = textStyles.mono;

export interface InputProps extends TextInputProps {
  label?: string;
  mono?: boolean;
  /** A button inside the field, at its end. */
  end?: React.ReactNode;
}

function Eye({ open, onPress }: { open: boolean; onPress: () => void }) {
  return <IconButton icon={open ? "eye-off" : "eye"} label={open ? "Hide password" : "Show password"} onPress={onPress} />;
}

/** A field with `secureTextEntry` can be read while its eye is open. */
export function Input({ label, mono, end, style, multiline, secureTextEntry, onFocus, onBlur, ...props }: InputProps) {
  const colors = useColors();
  const styles = useStyles();
  const scheme = useScheme();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.container}>
      {label ? <Txt kind="label" tone="ink2">{label}</Txt> : null}
      <View style={[styles.field, focused && styles.focused]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          selectionColor={colors.seal}
          keyboardAppearance={scheme}
          multiline={multiline}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          {...props}
          secureTextEntry={secureTextEntry && !shown}
          {...(shown && SECRET_INPUT)}
          style={[styles.input, mono && MONO, multiline && styles.multiline, style]}
        />
        {secureTextEntry && <Eye open={shown} onPress={() => setShown(!shown)} />}
        {end}
      </View>
    </View>
  );
}

const useStyles = themed((colors) => ({
  container: { gap: 7 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingRight: 6,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: colors.raised
  },
  focused: { borderColor: colors.ink },
  // Letter spacing said even when none: iOS reuses fields and keeps the last one's.
  input: { flex: 1, minWidth: 0, paddingVertical: 12, paddingLeft: 15, paddingRight: 9, color: colors.ink, fontFamily: textStyles.body.fontFamily, fontSize: 16, letterSpacing: 0 },
  // A pasted backup has thousands of characters: they scroll here, not the page.
  multiline: { minHeight: 104, maxHeight: 200, textAlignVertical: "top" }
}));
