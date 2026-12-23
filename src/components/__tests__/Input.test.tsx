import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { Input } from "../Input";

it("scrolls a long text inside the field instead of growing past the page", async () => {
  const screen = await render(<Input label="Contents" multiline value={"x".repeat(15_000)} />);
  expect(StyleSheet.flatten(screen.getByLabelText("Contents").props.style).maxHeight).toBeLessThanOrEqual(220);
});
