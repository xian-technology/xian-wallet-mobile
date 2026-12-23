import React from "react";
import {
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SvgUri, SvgXml } from "react-native-svg";

import { fonts, PAPER } from "../theme";
import { Seal } from "./Seal";

function isInlineSvg(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("<svg") || trimmed.startsWith("<?xml");
}

function isSvgUri(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith("data:image/svg+xml") || /\.svg(?:[?#].*)?$/.test(trimmed);
}

/**
 * The logo to load, or undefined for the letter avatar. A logo is a URL or SVG
 * the token's issuer chose, and react-native-svg follows URLs inside inline SVG,
 * so nothing is loaded for a token the user does not track, and only inline
 * SVG, data: images and https logos for one it does.
 */
export function tokenLogo(icon: string | undefined, tracked: boolean): string | undefined {
  const trimmed = icon?.trim();
  if (!tracked || !trimmed) {
    return undefined;
  }
  return isInlineSvg(trimmed) || /^(https:\/\/|data:image\/)/i.test(trimmed) ? trimmed : undefined;
}

/** Muted inks with white letters on them; saturated red is left to the seal. */
const ASSET_INKS = [
  "#3f5a7a", "#5d4a78", "#7a4a5e", "#8a5638", "#6f6330", "#4c6b3f", "#2f6b62", "#35627d", "#54546a", "#6b5a4c"
];

function assetColor(contract: string): string {
  let hash = 0;
  for (let i = 0; i < contract.length; i++) {
    hash = contract.charCodeAt(i) + ((hash << 5) - hash);
  }
  return ASSET_INKS[Math.abs(hash) % ASSET_INKS.length]!;
}

export function TokenAvatar({ contract, symbol, icon, tracked, size = 38 }: {
  contract: string;
  symbol: string;
  icon?: string;
  /** Whether the user tracks this asset; untracked assets get no logo. */
  tracked: boolean;
  size?: number;
}) {
  const logo = tokenLogo(icon, tracked);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [logo]);

  if (contract === "currency") {
    return <Seal size={size} round />;
  }
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (!logo || failed) {
    return (
      <View style={[styles.circle, circle, { backgroundColor: assetColor(contract) }]}>
        <Text allowFontScaling={false} style={{ color: PAPER, fontFamily: fonts.semiBold, fontSize: size * 0.42 }}>
          {(symbol || contract).charAt(0).toUpperCase()}
        </Text>
      </View>
    );
  }
  const image = { width: size, height: size, onError: () => setFailed(true) };
  return (
    <View style={[styles.circle, circle]}>
      {isInlineSvg(logo) ? (
        <SvgXml testID="token-logo-svg" xml={logo} {...image} />
      ) : isSvgUri(logo) ? (
        <SvgUri testID="token-logo-svg-uri" uri={logo} {...image} />
      ) : (
        <Image testID="token-logo-image" source={{ uri: logo }} style={circle} resizeMode="contain" onError={image.onError} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center", overflow: "hidden" }
});
