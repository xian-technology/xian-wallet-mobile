import React from "react";
import { Text, type TextProps } from "react-native";
import { textStyles, useColors, type Colors } from "../theme";

export interface TxtProps extends TextProps {
  kind?: keyof typeof textStyles;
  tone?: keyof Colors;
  center?: boolean;
}

/**
 * iOS shrinks a text by its font only. A line height that stays never fits a box a hair too low,
 * and the text ends at 4 points. So where a text may shrink, the font sets the height.
 */
const SHRINKS = { lineHeight: undefined };

/** Text in one of the app's styles. Headings are announced as such. */
export function Txt({ kind = "body", tone = "ink", center, style, ...props }: TxtProps) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole={kind === "display" || kind === "heading" ? "header" : undefined}
      maxFontSizeMultiplier={kind === "hero" || kind === "display" ? 1.2 : 1.6}
      {...props}
      style={[
        textStyles[kind],
        props.adjustsFontSizeToFit && SHRINKS,
        { color: colors[tone] },
        center && { textAlign: "center" },
        style
      ]}
    />
  );
}
