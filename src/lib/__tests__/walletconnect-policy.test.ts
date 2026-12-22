import { describe, expect, it, jest } from "@jest/globals";

jest.mock(
  "@xian-tech/provider",
  () => ({
    XIAN_WALLETCONNECT_NAMESPACE: "xian",
    XIAN_WALLETCONNECT_METHODS: [
      "xian_requestAccounts",
      "xian_signMessage",
      "xian_sendCall",
      "xian_watchAsset",
    ],
    XIAN_WALLETCONNECT_EVENTS: [
      "accountsChanged",
      "chainChanged",
      "connect",
      "disconnect",
    ],
    xianChainIdToCaip2: (chainId: string) => `xian:${chainId}`,
    xianChainIdFromCaip2: (value: string) =>
      value.startsWith("xian:") ? value.slice("xian:".length) : null,
    xianAccountToCaip10: (chainId: string, account: string) =>
      `xian:${chainId}:${account}`,
    xianAccountFromCaip10: (value: string) => {
      const match = value.match(/^xian:(.+):([^:]+)$/);
      return match ? { chainId: match[1], account: match[2] } : null;
    },
  }),
  { virtual: true }
);

import {
  authorizeXianWalletConnectRequest,
  walletConnectVerification,
  buildXianApprovedNamespaces,
  type WalletConnectProposalScope,
} from "../walletconnect-policy";

const ACCOUNT = "ab".repeat(32);

describe("WalletConnect least-privilege policy", () => {
  it("approves only required Xian permissions and ignores optional scope", () => {
    const namespaces = buildXianApprovedNamespaces({
      chainId: "xian-local",
      account: ACCOUNT,
      proposal: {
        requiredNamespaces: {
          xian: {
            chains: ["xian:xian-local"],
            methods: ["xian_requestAccounts", "xian_signMessage"],
            events: ["accountsChanged"],
          },
        },
        optionalNamespaces: {
          xian: {
            chains: ["xian:xian-local"],
            methods: ["xian_sendCall", "xian_watchAsset"],
            events: ["chainChanged", "disconnect"],
          },
        },
      },
    });

    expect(namespaces).toEqual({
      xian: {
        chains: ["xian:xian-local"],
        methods: ["xian_requestAccounts", "xian_signMessage"],
        events: ["accountsChanged"],
        accounts: [`xian:xian-local:${ACCOUNT}`],
      },
    });
  });

  it("approves the served part of a scope the WalletConnect SDK moved to optional", () => {
    // SignClient.connect() sends every required namespace as an optional one.
    const namespaces = buildXianApprovedNamespaces({
      chainId: "xian-local",
      account: ACCOUNT,
      proposal: {
        requiredNamespaces: {},
        optionalNamespaces: {
          eip155: { chains: ["eip155:1"], methods: ["eth_sendTransaction"], events: ["message"] },
          xian: {
            chains: ["xian:xian-other", "xian:xian-local"],
            methods: ["xian_sendCall", "xian_deleteWallet"],
            events: ["accountsChanged", "privateKeyChanged"],
          },
          "xian:xian-local": { methods: ["xian_signMessage"], events: [] },
        },
      },
    });

    expect(namespaces).toEqual({
      xian: {
        chains: ["xian:xian-local"],
        methods: ["xian_sendCall", "xian_signMessage"],
        events: ["accountsChanged"],
        accounts: [`xian:xian-local:${ACCOUNT}`],
      },
    });
  });

  it.each([
    {
      label: "inactive chain",
      proposal: {
        requiredNamespaces: {
          xian: {
            chains: ["xian:xian-other"],
            methods: ["xian_signMessage"],
            events: [],
          },
        },
      },
      reason: "UNSUPPORTED_CHAINS",
    },
    {
      label: "unsupported method",
      proposal: {
        requiredNamespaces: {
          xian: {
            chains: ["xian:xian-local"],
            methods: ["xian_deleteWallet"],
            events: [],
          },
        },
      },
      reason: "UNSUPPORTED_METHODS",
    },
    {
      label: "unsupported event",
      proposal: {
        requiredNamespaces: {
          xian: {
            chains: ["xian:xian-local"],
            methods: ["xian_signMessage"],
            events: ["privateKeyChanged"],
          },
        },
      },
      reason: "UNSUPPORTED_EVENTS",
    },
    {
      label: "optional-only proposal without a scope the wallet serves",
      proposal: {
        requiredNamespaces: {},
        optionalNamespaces: {
          eip155: { chains: ["eip155:1"], methods: ["xian_signMessage"], events: [] },
          xian: { chains: ["xian:xian-other"], methods: ["xian_signMessage"], events: [] },
          "xian:xian-local": { methods: ["xian_deleteWallet"], events: [] },
        },
      },
      reason: "UNSUPPORTED_NAMESPACE_KEY",
    },
  ])("rejects an adversarial $label proposal", ({ proposal, reason }) => {
    expect(() =>
      buildXianApprovedNamespaces({
        proposal: proposal as WalletConnectProposalScope,
        chainId: "xian-local",
        account: ACCOUNT,
      })
    ).toThrow(
      expect.objectContaining({ reason })
    );
  });

  it("enforces the live session method, chain, and account on every request", () => {
    const namespaces = {
      xian: {
        chains: ["xian:xian-local"],
        methods: ["xian_signMessage"],
        events: [],
        accounts: [`xian:xian-local:${ACCOUNT}`],
      },
    };

    expect(
      authorizeXianWalletConnectRequest({
        namespaces,
        caipChainId: "xian:xian-local",
        method: "xian_signMessage",
      })
    ).toEqual({ account: ACCOUNT, chainId: "xian-local" });
    expect(() =>
      authorizeXianWalletConnectRequest({
        namespaces,
        caipChainId: "xian:xian-local",
        method: "xian_sendCall",
      })
    ).toThrow(expect.objectContaining({ reason: "UNAUTHORIZED_METHOD" }));
    expect(() =>
      authorizeXianWalletConnectRequest({
        namespaces,
        caipChainId: "xian:xian-other",
        method: "xian_signMessage",
      })
    ).toThrow(expect.objectContaining({ reason: "UNSUPPORTED_CHAINS" }));
  });
});

describe("WalletConnect domain verification", () => {
  const context = (validation: string, isScam?: boolean) => ({
    verified: { origin: "https://app.example", validation, verifyUrl: "", isScam },
  });

  it("reports a verified domain", () => {
    expect(walletConnectVerification(context("VALID"))).toEqual({
      status: "verified",
      origin: "https://app.example",
    });
  });

  it("flags known scam domains before anything else", () => {
    expect(walletConnectVerification(context("VALID", true))).toMatchObject({ status: "scam" });
  });

  it("flags a domain that does not match the app metadata", () => {
    expect(walletConnectVerification(context("INVALID"))).toMatchObject({ status: "mismatch" });
  });

  it("treats unknown or missing verification as unverified", () => {
    expect(walletConnectVerification(context("UNKNOWN"))).toMatchObject({ status: "unverified" });
    expect(walletConnectVerification(undefined)).toEqual({ status: "unverified" });
  });
});
