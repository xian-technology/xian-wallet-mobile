import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, expect, it } from "@jest/globals";
import { AccountSeal, drawableSvg } from "../Seal";

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const DOT = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';
const show = (image: string | null) => render(<AccountSeal address={"ab".repeat(32)} image={image} />);

describe("AccountSeal", () => {
  it("shows the account's picture, and the seal without one", async () => {
    const png = "data:image/png;base64,AAAA";
    expect((await show(png)).getByTestId("account-picture").props.source).toEqual({ uri: png });
    expect((await show(svgUrl(DOT))).getByTestId("account-picture-svg")).toBeTruthy();
    expect((await show(null)).getByTestId("account-seal")).toBeTruthy();
  });

  it("returns to the seal when the picture does not load", async () => {
    const screen = await show("https://a.example/me.png");
    await fireEvent(screen.getByTestId("account-picture"), "error");
    expect(screen.getByTestId("account-seal")).toBeTruthy();
    await screen.rerender(<AccountSeal address={"ab".repeat(32)} image="https://a.example/new.png" />);
    expect(screen.getByTestId("account-picture")).toBeTruthy();
  });
});

describe("drawableSvg", () => {
  it("returns the markup of a picture that is complete in itself", () => {
    expect(drawableSvg(svgUrl(DOT))).toBe(DOT);
    expect(drawableSvg(`data:image/svg+xml;base64,${btoa(DOT)}`)).toBe(DOT);
    expect(drawableSvg(svgUrl("<svg><use href='#a'/><rect fill='url(#b)'/></svg>"))).not.toBeNull();
  });

  // react-native-svg, unlike an image element, loads what the markup points at.
  it.each([
    "<svg><image href='https://a.example/x.png'/></svg>",
    "<svg><svg:image href='x.png'/></svg>",
    "<svg><IMAGE href='x.png'/></svg>",
    "<svg><use xlink:href='//a.example/x.svg'/></svg>",
    "<svg><style>@import 'x.css'</style></svg>",
    "<!DOCTYPE svg [<!ENTITY a 'x'>]><svg>&a;</svg>",
    "<svg><use href='&#104;ttps:a'/></svg>"
  ])("does not draw %s", (svg) => {
    expect(drawableSvg(svgUrl(svg))).toBeNull();
  });

  it("does not draw markup it cannot read", () => {
    expect(drawableSvg("data:image/svg+xml,%")).toBeNull();
  });
});
