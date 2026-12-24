import React, { useCallback, useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { SvgUri, SvgXml } from "react-native-svg";

export function isInlineSvg(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("<svg") || trimmed.startsWith("<?xml");
}

function isSvgUri(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith("data:image/svg+xml") || /\.svg(?:[?#].*)?$/.test(trimmed);
}

/** A square picture by address or SVG markup, with `fallback` in its place until it is there. */
export function Logo({ uri, size, fallback }: { uri?: string; size: number; fallback: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [uri]);
  // SvgUri loads the picture again whenever these change.
  const onLoad = useCallback(() => setShown(true), []);
  const onError = useCallback(() => setShown(false), []);

  if (!uri) return <>{fallback}</>;
  if (isInlineSvg(uri)) return <InlineSvg key={uri} xml={uri} size={size} fallback={fallback} />;
  const box = { width: size, height: size };
  return (
    <View style={box}>
      {!shown && fallback}
      <View style={[StyleSheet.absoluteFill, { opacity: shown ? 1 : 0 }]}>
        {isSvgUri(uri)
          ? <SvgUri testID="logo-svg-uri" uri={uri} {...box} onLoad={onLoad} onError={onError} />
          : <Image testID="logo-image" source={{ uri }} style={box} resizeMode="contain" onLoad={onLoad} onError={onError} />}
      </View>
    </View>
  );
}

function InlineSvg({ xml, size, fallback }: { xml: string; size: number; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? <>{fallback}</> : <SvgXml testID="logo-svg" xml={xml} width={size} height={size} onError={() => setFailed(true)} />;
}
