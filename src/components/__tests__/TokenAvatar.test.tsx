import React from "react";
import { render } from "@testing-library/react-native";
import { describe, expect, it } from "@jest/globals";

import { TokenAvatar, tokenLogo } from "../TokenAvatar";

// A token's logo is a URL or SVG its issuer chose. Fetching it for a token the
// user never tracked tells the issuer the user's IP next to their address, and
// react-native-svg (unlike a browser <img>) also follows URLs inside inline SVG.
const remote = "https://issuer.example/logo.png?victim=abc";
const svgUrl = "https://issuer.example/logo.svg";
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';
const dataImage = "data:image/png;base64,iVBORw0KGgo=";

const rendered = async (icon: string, tracked: boolean) => {
  const screen = await render(<TokenAvatar contract="con_token" symbol="TOK" icon={icon} tracked={tracked} />);
  return {
    image: screen.queryAllByTestId("logo-image", { includeHiddenElements: true }).map((node) => node.props.source?.uri),
    svgXml: screen.queryAllByTestId("logo-svg").length,
    letter: screen.queryByText("T") !== null,
  };
};

describe("tokenLogo", () => {
  it("loads nothing for an untracked token", () => {
    for (const icon of [remote, svgUrl, svg, dataImage]) {
      expect(tokenLogo(icon, false)).toBeUndefined();
    }
  });

  it("loads a tracked token's https logo, data image and on-chain SVG", () => {
    for (const icon of [remote, svgUrl, svg, dataImage]) {
      expect(tokenLogo(` ${icon} `, true)).toBe(icon);
    }
  });

  it("loads no plain-http or other-scheme logo even when tracked", () => {
    for (const icon of ["http://issuer.example/a.png", "file:///etc/hosts", "ftp://a/b.png", "", undefined]) {
      expect(tokenLogo(icon, true)).toBeUndefined();
    }
  });
});

describe("TokenAvatar", () => {
  it("shows the letter avatar, not the issuer's logo, for an untracked token", async () => {
    expect(await rendered(remote, false)).toEqual({ image: [], svgXml: 0, letter: true });
    expect(await rendered(svg, false)).toEqual({ image: [], svgXml: 0, letter: true });
  });

  it("shows a tracked token's logo", async () => {
    expect((await rendered(remote, true)).image).toEqual([remote]);
    expect((await rendered(svg, true)).svgXml).toBe(1);
  });
});
