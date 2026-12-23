import React from "react";
import { Keyboard } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Button } from "../Button";

describe("a button and the keyboard", () => {
  const dismiss = jest.spyOn(Keyboard, "dismiss");
  beforeEach(() => dismiss.mockClear());

  // The answer appears above the button, where the open keyboard leaves no room for the fields it is about.
  it("ends typing before it acts", async () => {
    const act = jest.fn(() => expect(dismiss).toHaveBeenCalledTimes(1));
    const screen = await render(<Button title="Review" onPress={act} />);
    await fireEvent.press(screen.getByText("Review"));
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("leaves the keyboard open where a wrong password is typed again", async () => {
    const act = jest.fn();
    const screen = await render(<Button title="Unlock" keepsKeyboard onPress={act} />);
    await fireEvent.press(screen.getByText("Unlock"));
    expect(act).toHaveBeenCalledTimes(1);
    expect(dismiss).not.toHaveBeenCalled();
  });
});
