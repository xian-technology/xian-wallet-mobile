import React from "react";
import { View, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { accountSealPath, SEAL_CELLS } from "../lib/account-seal";
import { MARK_PATH, MARK_VIEW_BOX } from "../theme/brand";
import { PAPER, useColors } from "../theme";

export function Mark({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEW_BOX}>
      <Path d={MARK_PATH} fill={color} />
    </Svg>
  );
}

/** The seal: the Xian mark stamped out of red. */
export function Seal({ size, round = false }: { size: number; round?: boolean }) {
  const { seal } = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: round ? size / 2 : size * 0.235,
        backgroundColor: seal,
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      <Mark size={size * 0.62} color={PAPER} />
    </View>
  );
}

/** The mark behind a page, too faint to compete with it. */
export function Watermark({ size, style }: { size: number; style?: ViewStyle }) {
  const { ink } = useColors();
  return (
    <View pointerEvents="none" style={[{ position: "absolute", opacity: 0.045 }, style]}>
      <Mark size={size} color={ink} />
    </View>
  );
}

/** Tells accounts apart at a glance; the address stays the identity. */
export function AccountSeal({ address, size = 34 }: { address: string; size?: number }) {
  const { ink, bg } = useColors();
  return (
    <View style={{ width: size, height: size, padding: size * 0.19, borderRadius: size * 0.28, backgroundColor: ink }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${SEAL_CELLS} ${SEAL_CELLS}`}>
        <Path d={accountSealPath(address)} fill={bg} />
      </Svg>
    </View>
  );
}
