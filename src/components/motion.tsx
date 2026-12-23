import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

/** The website's curve: quick to leave, slow to arrive. */
export const EASE = Easing.bezier(0.2, 0.7, 0.1, 1);

let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled?.()?.then((enabled) => (reduceMotion = enabled));
AccessibilityInfo.addEventListener?.("reduceMotionChanged", (enabled) => (reduceMotion = enabled));

/** Animated time, or none for a user who asked the system for less motion. */
export function motionTime(milliseconds: number): number {
  return reduceMotion ? 0 : milliseconds;
}

type Entrance = "rise" | "stamp";

const ENTRANCES: Record<Entrance, { time: number; from: (value: Animated.Value) => Animated.WithAnimatedObject<ViewStyle> }> = {
  rise: {
    time: 480,
    from: (value) => ({
      opacity: value,
      transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }]
    })
  },
  // The seal comes down on the paper.
  stamp: {
    time: 560,
    from: (value) => ({
      opacity: value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
      transform: [
        { scale: value.interpolate({ inputRange: [0, 0.65, 1], outputRange: [1.7, 0.94, 1] }) },
        { rotate: value.interpolate({ inputRange: [0, 0.65, 1], outputRange: ["-9deg", "0deg", "0deg"] }) }
      ]
    })
  }
};

interface EnterProps {
  children: React.ReactNode;
  kind?: Entrance;
  /** Place in a sequence: each one starts a little after the one before. */
  order?: number;
  style?: StyleProp<ViewStyle>;
}

/** Plays once, when its content first appears. */
export function Enter({ children, kind = "rise", order = 0, style }: EnterProps) {
  const [value] = useState(() => new Animated.Value(0));
  const { time, from } = ENTRANCES[kind];
  useEffect(() => {
    const animation = Animated.timing(value, {
      toValue: 1,
      duration: motionTime(time),
      delay: motionTime(order * 55),
      easing: EASE,
      useNativeDriver: true
    });
    animation.start();
    return () => animation.stop();
  }, [order, time, value]);
  return <Animated.View style={[from(value), style]}>{children}</Animated.View>;
}

/** Breathes while something is under way. */
export function Pulse({ children }: { children: React.ReactNode }) {
  const [value] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduceMotion) return;
    const step = (toValue: number) =>
      Animated.timing(value, { toValue, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([step(0.9), step(1)]));
    animation.start();
    return () => animation.stop();
  }, [value]);
  return <Animated.View style={{ transform: [{ scale: value }] }}>{children}</Animated.View>;
}

/** Lets a control give way a little under the finger. */
export function usePressScale(pressed = 0.97) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) => () => {
    Animated.timing(scale, { toValue, duration: motionTime(160), easing: EASE, useNativeDriver: true }).start();
  };
  return { style: { transform: [{ scale }] }, onPressIn: to(pressed), onPressOut: to(1) };
}
