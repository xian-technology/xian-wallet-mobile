import { describe, expect, it } from "@jest/globals";

import {
  assertRpcTransportAllowed,
  isLoopbackHttpUrl,
  rpcOptionsForState,
} from "../network-security";

describe("network security", () => {
  it("accepts bracketed IPv6 loopback HTTP RPC URLs", () => {
    expect(isLoopbackHttpUrl("http://[::1]:26657")).toBe(true);
    expect(() =>
      assertRpcTransportAllowed("http://[::1]:26657", false)
    ).not.toThrow();
  });

  it("rejects non-loopback IPv6 HTTP RPC URLs unless explicitly allowed", () => {
    const rpcUrl = "http://[2001:db8::1]:26657";

    expect(isLoopbackHttpUrl(rpcUrl)).toBe(false);
    expect(() => assertRpcTransportAllowed(rpcUrl, false)).toThrow(
      "HTTP RPC URLs are disabled"
    );
    expect(() => assertRpcTransportAllowed(rpcUrl, true)).not.toThrow();
  });
});

it.each(["file:///tmp/rpc", "ftp://node.example", "ws://localhost:26657", "javascript:alert(1)", "data:application/json,{}"])("rejects unsupported RPC protocol %s even with HTTP opt-in", rpcUrl => {
  expect(() => assertRpcTransportAllowed(rpcUrl, true)).toThrow(/must start with http:\/\/ or https:\/\//);
  expect(() => assertRpcTransportAllowed(rpcUrl, false)).toThrow(/must start with http:\/\/ or https:\/\//);
});
it("accepts HTTPS endpoints", () => {
  expect(() => assertRpcTransportAllowed("https://node.example", false)).not.toThrow();
});

it("gives the RPC client the active network's transport policy and configured chain", () => {
  const state = {
    activeNetworkId: "custom",
    networkPresets: [
      { id: "local" },
      { id: "custom", chainId: "xian-expected", allowInsecureHttp: true },
    ],
  };

  expect(rpcOptionsForState(state)).toEqual({ allowInsecureHttp: true, expectedChainId: "xian-expected" });
  expect(rpcOptionsForState({ ...state, activeNetworkId: "gone" })).toEqual({
    allowInsecureHttp: false,
    expectedChainId: undefined,
  });
  expect(rpcOptionsForState({ ...state, activeNetworkId: "local" })).toEqual({
    allowInsecureHttp: false,
    expectedChainId: undefined,
  });
});
