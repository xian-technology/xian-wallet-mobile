import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { textStyles } from "../../theme";
import { Amount } from "../Amount";
import { Button } from "../Button";
import { Txt } from "../Txt";

/** iOS shrinks text by its font only. A line height that stays never fits a box a hair too low, and the text ends at 4 points. */
type Node = { props: { style?: unknown }; children?: unknown[] };
const lineHeights = (node: Node): unknown[] => [
  (StyleSheet.flatten(node.props.style as never) as { lineHeight?: number } | undefined)?.lineHeight,
  ...(node.children ?? []).filter((c): c is Node => typeof c === "object" && c !== null).flatMap(lineHeights)
];

it("leaves the line height to the font where a text may shrink", async () => {
  const s = await render(
    <>
      <Txt testID="fixed" kind="title">Fixed</Txt>
      <Button title="Open invoice file" onPress={() => {}} />
      <Amount testID="amount" kind="hero" value="12.5" unit="XIAN" />
    </>
  );
  expect(lineHeights(s.getByTestId("fixed") as never)).toEqual([textStyles.title.lineHeight]);
  expect(lineHeights(s.getByText("Open invoice file") as never)).toEqual([undefined]);
  expect(lineHeights(s.getByTestId("amount") as never)).toEqual([undefined, undefined, undefined]);
});
