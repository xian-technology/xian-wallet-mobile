import React from "react";
import { StyleSheet, type TextStyle } from "react-native";
import { render } from "@testing-library/react-native";
import { textStyles } from "../../theme";
import { Amount } from "../Amount";
import { Button, IconButton } from "../Button";
import { Row } from "../Row";

const nothing = () => undefined;

describe("what a screen reader says", () => {
  it("names a button while it works, and calls it busy only then", async () => {
    const screen = await render(<Button title="Create wallet" loading onPress={nothing} />);
    expect(screen.getByRole("button", { name: "Create wallet", busy: true })).toBeTruthy();
    await screen.rerender(<Button title="Create wallet" onPress={nothing} />);
    expect(screen.getByRole("button", { name: "Create wallet", busy: false })).toBeTruthy();
  });

  // Android reads a glyph of an icon font as part of the name around it.
  it("never reads an icon", async () => {
    const screen = await render(
      <>
        <Button title="Copy" icon="copy" onPress={nothing} />
        <IconButton icon="refresh-cw" label="Refresh" onPress={nothing} />
        <Row title="Contacts" icon="users" leads="in" onPress={nothing} />
      </>
    );
    const icons = screen.container.queryAll(({ type }) => type === "Feather");
    expect(icons).toHaveLength(4);
    for (const { props } of icons) {
      expect(props).toMatchObject({ importantForAccessibility: "no", accessibilityElementsHidden: true });
    }
  });
});

describe("an amount", () => {
  // Android takes the line height of the last piece for the whole line, which cuts off bigger digits.
  it("keeps one line height for the digits and the unit", async () => {
    const screen = await render(<Amount value="12.5" unit="XIAN" kind="hero" />);
    const heights = [/^12/, ".5", /XIAN/].map((text) => StyleSheet.flatten(screen.getByText(text).props.style).lineHeight);
    expect(new Set(heights)).toEqual(new Set([StyleSheet.flatten(textStyles.hero as object as TextStyle).lineHeight]));
  });
});
