import React from "react";
import { fonts } from "../theme";
import { Txt, type TxtProps } from "./Txt";

/** An amount whose whole coins carry the weight and whose fraction steps back. */
export function Amount({ value, unit, ...text }: { value: string; unit?: string } & Omit<TxtProps, "children">) {
  const [whole, fraction] = value.split(".");
  return (
    <Txt numberOfLines={1} adjustsFontSizeToFit {...text}>
      {whole}
      {fraction ? <Txt {...text} tone="muted">.{fraction}</Txt> : null}
      {unit ? <Txt tone="muted" style={{ fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: 0 }}>{`  ${unit}`}</Txt> : null}
    </Txt>
  );
}
