import { describe, expect, it } from "@jest/globals";

import { putNetwork, removeNetwork } from "../network-presets";
import type { StoredWalletState } from "../storage";

const local = { id: "local", name: "Local", rpcUrl: "http://127.0.0.1:26657", dashboardUrl: "http://127.0.0.1:8080", builtin: true };
const mine = { id: "mine", name: "Mine", rpcUrl: "https://old.example", dashboardUrl: "https://old-board.example", chainId: "a" };
const wallet = {
  activeNetworkId: "mine", rpcUrl: mine.rpcUrl, dashboardUrl: mine.dashboardUrl, networkPresets: [local, mine],
} as StoredWalletState;

describe("network presets", () => {
  it("uses the new endpoints of the active network at once", () => {
    const edited = { ...mine, rpcUrl: "https://new.example", dashboardUrl: undefined, chainId: undefined };
    expect(putNetwork(wallet, edited)).toEqual({
      ...wallet, rpcUrl: "https://new.example", dashboardUrl: undefined, networkPresets: [local, edited],
    });
  });

  it("keeps the active endpoints when another network is edited or added", () => {
    const next = putNetwork(putNetwork(wallet, { id: "local", name: "Renamed", rpcUrl: "http://127.0.0.1:1" }), { id: "c", name: "C", rpcUrl: "https://c.example" });
    expect(next).toMatchObject({ activeNetworkId: "mine", rpcUrl: "https://old.example" });
    expect(next.networkPresets.map(({ id, name, builtin }) => [id, name, builtin])).toEqual([
      ["local", "Renamed", true], ["mine", "Mine", undefined], ["c", "C", undefined],
    ]);
  });

  it("falls back to another network only when the active one is removed", () => {
    expect(removeNetwork(wallet, "mine")).toMatchObject({
      activeNetworkId: "local", rpcUrl: local.rpcUrl, dashboardUrl: local.dashboardUrl, networkPresets: [local],
    });
    expect(removeNetwork(wallet, "local")).toMatchObject({ activeNetworkId: "mine", rpcUrl: mine.rpcUrl, networkPresets: [mine] });
  });
});
