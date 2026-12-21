import { describe, expect, it } from "@jest/globals";

import { assetSubline } from "../assets";

// Names and symbols are free text any token can copy; the contract is not.
describe("assetSubline", () => {
  it("always names the contract", () => {
    expect(assetSubline({ contract: "con_fake", name: "Xian" })).toBe("Xian · con_fake");
    expect(assetSubline({ contract: "currency", name: "Xian" })).toBe("Xian · currency");
    expect(assetSubline({ contract: "con_x" })).toBe("con_x");
    expect(assetSubline({ contract: "con_x", name: null })).toBe("con_x");
    expect(assetSubline({ contract: "con_x", name: " con_x " })).toBe("con_x");
  });
});
