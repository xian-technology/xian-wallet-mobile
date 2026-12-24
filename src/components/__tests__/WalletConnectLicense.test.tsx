import { readFileSync } from "node:fs";
import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, expect, it } from "@jest/globals";
import { WALLETCONNECT_LICENSE } from "../../lib/walletconnect-license";
import { WalletConnectLicense } from "../WalletConnectLicense";

describe("WalletConnect license", () => {
  it("is the text of the installed version", () => {
    for (const name of ["core", "react-native-compat", "utils", "pay"]) {
      expect(WALLETCONNECT_LICENSE).toBe(readFileSync(`node_modules/@walletconnect/${name}/LICENSE.md`, "utf8"));
    }
    expect(WALLETCONNECT_LICENSE).toBe(readFileSync("node_modules/@reown/walletkit/LICENSE.md", "utf8"));
  });

  it("can be read in the app together with the notice", async () => {
    const page = await render(<WalletConnectLicense />);
    expect(page.queryByText(/Reown, Inc/)).toBeNull();

    await fireEvent.press(page.getByText("WalletConnect license"));

    expect(page.getByText("Portions © 2025 Reown, Inc. All Rights Reserved")).toBeTruthy();
    expect(page.getByText(/^WALLETCONNECT COMMUNITY LICENSE AGREEMENT/)).toBeTruthy();
    expect(page.queryByText(/[*\\]|\b_\W|\W_\b/)).toBeNull();
    expect(page.getByText(/hsforms\.com\/1_oWa8QkwRXi6oR0nZ_SIxQnxw6s/)).toBeTruthy();
  });
});
