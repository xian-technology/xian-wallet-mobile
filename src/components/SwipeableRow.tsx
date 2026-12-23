import React, { useRef } from "react";
import {
  View,
  StyleSheet,
  Animated,
  PanResponder,
  type LayoutChangeEvent,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { PAPER, useColors } from "../theme";
import { Txt } from "./Txt";

const SWIPE_THRESHOLD = 80;
/** What shows under a swiped row is no text of its own. */
const UNSEEN = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

interface SwipeableRowProps {
  children: React.ReactNode;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}

/** An asset's row: swiped left it leads to sending, swiped right it hides the asset. */
export function SwipeableRow({ children, onSwipeLeft, onSwipeRight }: SwipeableRowProps) {
  const colors = useColors();
  const translateX = useRef(new Animated.Value(0)).current;
  const rowWidth = useRef(0);
  // The responder is made once; the handlers it calls are the latest ones.
  const handlers = useRef({ onSwipeLeft, onSwipeRight });
  handlers.current = { onSwipeLeft, onSwipeRight };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => {
        // Only activate for horizontal swipes
        return Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy * 1.5);
      },
      onPanResponderMove: (_, gesture) => {
        let dx = gesture.dx;
        // Apply resistance past threshold
        const max = rowWidth.current * 0.4;
        if (Math.abs(dx) > max) {
          dx = Math.sign(dx) * (max + (Math.abs(dx) - max) * 0.3);
        }
        translateX.setValue(dx);
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx > SWIPE_THRESHOLD) {
          // Swipe right → animate out then trigger (hide)
          Animated.timing(translateX, {
            toValue: rowWidth.current,
            duration: 200,
            useNativeDriver: true,
          }).start(() => {
            translateX.setValue(0);
            handlers.current.onSwipeRight();
          });
        } else if (gesture.dx < -SWIPE_THRESHOLD) {
          // Swipe left → quick snap back then navigate (send)
          translateX.setValue(0);
          handlers.current.onSwipeLeft();
        } else {
          // Snap back
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            tension: 100,
            friction: 10,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          tension: 100,
          friction: 10,
        }).start();
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    rowWidth.current = e.nativeEvent.layout.width;
  };

  // Background opacity based on swipe distance
  const leftOpacity = translateX.interpolate({
    inputRange: [-SWIPE_THRESHOLD * 2, -SWIPE_THRESHOLD, 0],
    outputRange: [1, 0.8, 0],
    extrapolate: "clamp",
  });

  const rightOpacity = translateX.interpolate({
    inputRange: [0, SWIPE_THRESHOLD, SWIPE_THRESHOLD * 2],
    outputRange: [0, 0.8, 1],
    extrapolate: "clamp",
  });

  return (
    <View style={styles.container} onLayout={handleLayout}>
      <Animated.View {...UNSEEN} style={[styles.behind, { justifyContent: "flex-end", backgroundColor: colors.ink, opacity: leftOpacity }]}>
        <Feather name="arrow-up" size={18} color={colors.bg} />
        <Txt kind="label" tone="bg">Send</Txt>
      </Animated.View>
      <Animated.View {...UNSEEN} style={[styles.behind, { backgroundColor: colors.muted, opacity: rightOpacity }]}>
        <Txt kind="label" style={{ color: PAPER }}>Hide</Txt>
        <Feather name="eye-off" size={18} color={PAPER} />
      </Animated.View>

      {/* Foreground row */}
      <Animated.View
        style={{ backgroundColor: colors.raised, transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "hidden" },
  behind: { ...StyleSheet.absoluteFill, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20 }
});
