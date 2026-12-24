import React from "react";
import { act, render } from "@testing-library/react-native";
import { beforeEach, expect, it, jest } from "@jest/globals";
import { Text } from "react-native";

import { Logo } from "../Logo";

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';
const fetched = jest.fn(async (_url: string) => ({ ok: true, status: 200, text: async () => svg }));
const logo = (uri: string | undefined) => <Logo uri={uri} size={38} fallback={<Text>D</Text>} />;
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });

beforeEach(() => {
  fetched.mockClear();
  globalThis.fetch = fetched as never;
});

it("draws an SVG from the web, which the image element of the phone cannot", async () => {
  const screen = await render(logo("https://dao.example/favicon.svg?v=2"));
  await settle();
  expect(fetched).toHaveBeenCalledWith("https://dao.example/favicon.svg?v=2");
  expect(screen.queryByText("D")).toBeNull();
  expect(screen.queryByTestId("logo-image")).toBeNull();
});

it("loads an SVG once, however often the screen is drawn again", async () => {
  const screen = await render(logo("https://dao.example/favicon.svg"));
  await settle();
  await screen.rerender(logo("https://dao.example/favicon.svg"));
  await settle();
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("shows the letter until the picture is there, and when it never comes", async () => {
  fetched.mockRejectedValueOnce(new Error("offline"));
  const screen = await render(logo("https://dao.example/favicon.svg"));
  expect(screen.getByText("D")).toBeTruthy();
  await settle();
  expect(screen.getByText("D")).toBeTruthy();

  await screen.rerender(logo("https://dao.example/other.svg"));
  await settle();
  expect(screen.queryByText("D")).toBeNull();
});

it("shows any other picture with the image element, and the letter without a picture", async () => {
  const screen = await render(logo("https://dao.example/icon.png"));
  const image = screen.getByTestId("logo-image", { includeHiddenElements: true });
  expect(image.props.source).toEqual({ uri: "https://dao.example/icon.png" });
  expect(screen.getByText("D")).toBeTruthy();
  await act(async () => image.props.onLoad());
  expect(screen.queryByText("D")).toBeNull();
  await screen.rerender(logo("https://dao.example/next.png"));
  expect(screen.getByText("D")).toBeTruthy();
  await act(async () => image.props.onError());
  expect(screen.getByText("D")).toBeTruthy();

  await screen.rerender(logo(undefined));
  expect(screen.queryByTestId("logo-image")).toBeNull();
  expect(screen.getByText("D")).toBeTruthy();
});
