import React from "react";
import { Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { moved, ReorderList, shiftWhileDragging } from "../ReorderList";

it("moves one item and keeps the others in order", () => {
  expect(moved(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
  expect(moved(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
});

it("makes room for the dragged row between its old and its new place", () => {
  const shifts = (from: number, to: number) => [0, 1, 2, 3].map((index) => shiftWhileDragging(index, { from, to }));
  expect(shifts(0, 2)).toEqual([0, -1, -1, 0]);
  expect(shifts(3, 1)).toEqual([0, 1, 1, 0]);
  expect(shiftWhileDragging(1, null)).toBe(0);
});

it("lets a screen reader move a row, but not past the ends", async () => {
  const onReorder = jest.fn();
  const screen = await render(
    <ReorderList items={["a", "b", "c"]} keyOf={(item) => item} nameOf={(item) => item.toUpperCase()} renderItem={(item) => <Text>{item}</Text>} onReorder={onReorder} onDragging={jest.fn()} />
  );
  const step = (name: string, actionName: string) =>
    fireEvent(screen.getByLabelText(`Position of ${name}`), "accessibilityAction", { nativeEvent: { actionName } });
  await step("B", "increment");
  await step("B", "decrement");
  await step("A", "increment");
  await step("C", "decrement");
  expect(onReorder.mock.calls).toEqual([[1, 0], [1, 2]]);
});
