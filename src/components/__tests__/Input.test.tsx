import { StyleSheet } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Input, SECRET_INPUT } from "../Input";

it("scrolls a long text inside the field instead of growing past the page", async () => {
  const screen = await render(<Input label="Contents" multiline value={"x".repeat(15_000)} />);
  expect(StyleSheet.flatten(screen.getByLabelText("Contents").props.style).maxHeight).toBeLessThanOrEqual(220);
});

it("shows a typed password while asked to, and still keeps it from the keyboard", async () => {
  const screen = await render(<Input label="Password" secureTextEntry value="correct horse" />);
  const field = () => screen.getByLabelText("Password").props;
  expect(field().secureTextEntry).toBe(true);
  await fireEvent.press(screen.getByLabelText("Show password"));
  expect(field()).toMatchObject({ secureTextEntry: false, ...SECRET_INPUT });
  await fireEvent.press(screen.getByLabelText("Hide password"));
  expect(field().secureTextEntry).toBe(true);
});

it("offers to show nothing in a field that hides nothing", async () => {
  const screen = await render(<Input label="Name" value="Alice" />);
  expect(screen.queryByLabelText("Show password")).toBeNull();
});
