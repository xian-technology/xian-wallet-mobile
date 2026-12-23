import React from "react";
import { DeviceEventEmitter, Platform, StyleSheet, Text, type TextStyle } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Screen } from "../Screen";
import { Sheet } from "../Sheet";

const os = Platform.OS;
afterEach(() => { Platform.OS = os; });

/** The app draws edge to edge, so Android does not make the window smaller for the keyboard either. */
it.each([
  ["page", "ios"], ["page", "android"], ["sheet", "ios"], ["sheet", "android"]
] as const)("keeps the foot of a %s above the keyboard on %s", async (kind, platform) => {
  Platform.OS = platform;
  const foot = <Text>Unlock</Text>;
  const s = await render(
    kind === "page" ? <Screen footer={foot}><Text>Page</Text></Screen> : <Sheet visible title="Rename" onClose={() => {}}>{foot}</Sheet>
  );
  const room = () => s.container.queryAll(({ props }) => typeof props.onLayout === "function" && (StyleSheet.flatten(props.style as TextStyle)?.flex === 1))[0]!;
  await fireEvent(room(), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } }, persist: () => {} });
  await act(async () => {
    DeviceEventEmitter.emit(platform === "ios" ? "keyboardWillShow" : "keyboardDidShow", {
      duration: 0, easing: "keyboard", endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 }
    });
  });
  expect(StyleSheet.flatten(room().props.style as TextStyle).paddingBottom).toBe(300);
});
