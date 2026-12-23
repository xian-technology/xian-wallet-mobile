import React from "react";
import { Text } from "react-native";
import { fonts, useColors } from "../theme";
import { Txt, type TxtProps } from "./Txt";

/** An amount whose whole coins carry the weight and whose fraction steps back. */
export function Amount({ value, unit, ...text }: { value: string; unit?: string } & Omit<TxtProps, "children">) {
  const { muted: color } = useColors();
  const [whole, fraction] = value.split(".");
  return (
    <Txt numberOfLines={1} adjustsFontSizeToFit {...text}>
      {whole}
      {fraction ? <Text style={{ color }}>.{fraction}</Text> : null}
      {unit ? <Text style={{ color, fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: 0 }}>{`  ${unit}`}</Text> : null}
    </Txt>
  );
}
