import React from "react";
import { Feather } from "@expo/vector-icons";

type IconProps = React.ComponentProps<typeof Feather>;
export type IconName = IconProps["name"];

/** A picture next to words that say the same: a screen reader skips it, or it would read the glyph. */
export function Icon(props: IconProps) {
  return <Feather {...props} accessibilityElementsHidden importantForAccessibility="no" />;
}
