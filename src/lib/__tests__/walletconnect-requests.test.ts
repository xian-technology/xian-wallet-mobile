import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const MOCK_ACCOUNT = "ab".repeat(32);
const MOCK_CHAIN_ID = "xian-devnet-1";

type Handler = (event: unknown) => void;

const mockHandlers = new Map<string, Handler>();
const mockRespondSessionRequest = jest.fn(async (_input: unknown) => undefined);
const mockBroadcast = jest.fn() as jest.Mock;
const mockSigningChainId = jest.fn(async () => MOCK_CHAIN_ID) as jest.Mock;
const mockEstimateChi = jest.fn() as jest.Mock;
const mockApproveSession = jest.fn() as jest.Mock;
const mockRejectSession = jest.fn() as jest.Mock;
const mockDisconnectSession = jest.fn(async (_input: { topic: string }) => undefined);
let mockOtherSessions: Record<string, object> = {};
const mockReceiptWithin = jest.fn(async (..._args: unknown[]): Promise<unknown> => null);
const APPROVED_AT = Date.UTC(2026, 11, 24, 16, 56);
const mockExpiry = APPROVED_AT / 1000 + 7 * 24 * 3600;

jest.mock("@walletconnect/react-native-compat", () => ({}));
jest.mock("fast-text-encoding", () => ({}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { walletConnectProjectId: "test-project" } } },
}));
jest.mock("expo-linking", () => ({
  getInitialURL: () => mockInitialUrl(),
  addEventListener: (_event: string, listener: (event: { url: string }) => void) => {
    mockLinkListener = listener;
    return { remove: jest.fn() };
  },
}));
const mockCore = jest.fn();
const mockInitialUrl = jest.fn(async (): Promise<string | null> => null);
let mockLinkListener: (event: { url: string }) => void = () => undefined;
const mockPair = jest.fn(async (_input: { uri: string }) => undefined);
jest.mock("@walletconnect/core", () => ({ Core: class { constructor(options: unknown) { mockCore(options); } } }));
jest.mock(
  "@walletconnect/jsonrpc-utils",
  () => ({
    formatJsonRpcResult: (id: number, result: unknown) => ({ id, result }),
    formatJsonRpcError: (id: number, error: unknown) => ({ id, error }),
  }));
jest.mock(
  "@walletconnect/utils",
  () => ({ getSdkError: (reason: string) => ({ code: 0, message: reason }) }));
jest.mock(
  "@reown/walletkit",
  () => ({
    WalletKit: {
      init: jest.fn(async () => ({
        on: (event: string, handler: Handler) => mockHandlers.set(event, handler),
        getActiveSessions: () => ({
          ...mockOtherSessions,
          topic: { topic: "topic", expiry: mockExpiry, peer: { metadata: { name: "Dapp" } } },
        }),
        pair: (input: { uri: string }) => mockPair(input),
        respondSessionRequest: (input: unknown) => mockRespondSessionRequest(input),
        approveSession: (input: unknown) => mockApproveSession(input),
        rejectSession: (input: unknown) => mockRejectSession(input),
        disconnectSession: (input: { topic: string }) => mockDisconnectSession(input),
      })),
    },
  }));
jest.mock(
  "@xian-tech/client",
  () => ({
    createXianMessageSigningPayload: jest.fn(() => "payload"),
    Ed25519Signer: class {
      signMessage() {
        return "signature";
      }
    },
  }));
jest.mock(
  "@xian-tech/provider",
  () => ({
    createXianDappPolicyForRequest: jest.fn(() => null),
    findMatchingXianDappPolicy: jest.fn(() => ({ matched: false })),
    parseXianDappAction: jest.fn((request: { method: string; params?: unknown }) => {
      if (request.method !== "xian_sendCall") return null;
      const root = (Array.isArray(request.params) ? request.params[0] : request.params) as {
        intent: Record<string, unknown>;
      };
      const intent = root.intent;
      return {
        method: request.method,
        contract: intent.contract,
        function: intent.function,
        chi: intent.chiSupplied ?? intent.chi,
        kwargs: intent.kwargs,
      };
    }),
    xianChainIdFromCaip2: (value: string) =>
      value.startsWith("xian:") ? value.slice("xian:".length) : null,
  }),
  // Jest cannot resolve the package: it exports only an "import" condition.
  // Every other mocked package resolves, so only this mock is virtual (a
  // virtual mock of a resolvable package leaks into later test files).
  { virtual: true }
);
const mockSentForSites = new Map<string, string>();
jest.mock("../storage", () => ({
  loadSentForSite: jest.fn(async (request: string) => mockSentForSites.get(request)),
  saveSentForSite: jest.fn(async (request: string, txHash: string) => { mockSentForSites.set(request, txHash); }),
  loadWalletState: jest.fn(async () => null),
  updateWalletState: jest.fn(async () => null),
  touchTrustedDappPolicy: jest.fn(async () => undefined),
  upsertTrustedDappPolicy: jest.fn(async () => undefined),
}));
jest.mock("../wallet-controller", () => ({
  loadUnlockedWalletMaterial: jest.fn(async () => ({
    state: {
      publicKey: MOCK_ACCOUNT,
      rpcUrl: "http://127.0.0.1:26657",
      networkPresets: [],
      trustedDappPolicies: [],
    },
    privateKey: "11".repeat(32),
  })),
}));
jest.mock("../rpc-client", () => ({
  ChainMismatchError: (jest.requireActual("../rpc-client") as Record<string, unknown>).ChainMismatchError,
  XianRpcClient: class {
    async getChainId() {
      return MOCK_CHAIN_ID;
    }
    async assertLegacyMessageSigning() {}
    async signingChainId() {
      return mockSigningChainId();
    }
    async estimateChi(...args: unknown[]) {
      return mockEstimateChi(...args);
    }
    async receiptWithin(...args: unknown[]) {
      return mockReceiptWithin(...args);
    }
    async getChiRate() {
      return 20;
    }
    async buildTransaction(input: Record<string, unknown>) {
      return {
        payload: {
          sender: input.sender,
          contract: input.contract,
          function: input.function,
          kwargs: input.kwargs,
          chain_id: MOCK_CHAIN_ID,
          nonce: 1,
          chi_supplied: 1000,
        },
      };
    }
    async signTransaction(_privateKey: string, tx: unknown) {
      return tx;
    }
    async broadcastSignedTransaction(...args: unknown[]) {
      return mockBroadcast(...args);
    }
    async sendCall({ onPreparedTransaction, ...input }: Record<string, unknown>) {
      await (onPreparedTransaction as jest.Mock | undefined)?.({ txHash: "SENT" });
      return mockBroadcast({ payload: {
        sender: MOCK_ACCOUNT, contract: input.contract, function: input.function,
        kwargs: input.kwargs, chain_id: input.chainId, nonce: 1,
        chi_supplied: input.chiSupplied ?? input.chi
      } });
    }
  },
}));
jest.mock("../network-security", () => ({
  ...jest.requireActual<typeof import("../network-security")>("../network-security"),
  rpcOptionsForState: () => ({ allowInsecureHttp: true }),
}));
jest.mock("../local-activity", () => ({
  activityNetworkKey: () => "key",
  makeLocalActivityTx: jest.fn(() => null),
  saveLocalActivityTx: jest.fn(async () => undefined),
}));
jest.mock("../signing-policy", () => ({ isUnsafeMessageToSign: () => false }));
jest.mock("../walletconnect-policy", () => ({
  ...(jest.requireActual("../walletconnect-policy") as object),
  authorizeXianWalletConnectRequest: jest.fn(() => ({ account: MOCK_ACCOUNT, chainId: MOCK_CHAIN_ID })),
  buildXianApprovedNamespaces: jest.fn(),
}));

import { SimulationFailedError } from "../simulation";
import { ChainMismatchError } from "../rpc-client";
import {
  approveWalletConnectProposal,
  approveWalletConnectRequest,
  getWalletConnectState,
  endOrphanedSessions,
  initializeWalletConnect,
  onSiteTransactionSettled,
  openWalletConnectLinks,
  watchWalletConnectLinks,
  rejectWalletConnectProposal,
  rejectWalletConnectRequest,
} from "../walletconnect";

const mockStorage = jest.requireMock("../storage") as Record<string, jest.Mock>;
const mockProvider = jest.requireMock("@xian-tech/provider") as Record<string, jest.Mock>;
const mockController = jest.requireMock("../wallet-controller") as Record<string, jest.Mock>;
const mockPolicy = jest.requireMock("../walletconnect-policy") as Record<string, jest.Mock>;
const mockActivity = jest.requireMock("../local-activity") as Record<string, jest.Mock>;

const WALLET_STATE = {
  publicKey: MOCK_ACCOUNT,
  rpcUrl: "http://127.0.0.1:26657",
  networkPresets: [],
  trustedDappPolicies: [],
};

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flush(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

let nextRequestId = 100;

async function queueSendCall(
  intent: Record<string, unknown> = {
    contract: "currency",
    function: "transfer",
    kwargs: { amount: 5, to: "bob" },
    chi: 1000,
  },
  verifyContext?: unknown,
  wrapParams = false
): Promise<number> {
  await initializeWalletConnect();
  const id = nextRequestId++;
  mockHandlers.get("session_request")?.({
    id,
    topic: "topic",
    verifyContext,
    params: {
      chainId: `xian:${MOCK_CHAIN_ID}`,
      request: { method: "xian_sendCall", params: wrapParams ? [{ intent }] : { intent } },
    },
  });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await flush();
    if (getWalletConnectState().requests.some((request) => request.id === id)) {
      return id;
    }
  }
  throw new Error("request was not queued");
}

describe("links from apps", () => {
  const link = (topic: string) => `xianwallet://wc?uri=${encodeURIComponent(`wc:${topic}@2?symKey=ab`)}`;
  beforeEach(() => { mockPair.mockClear(); });

  it("waits with a link until the wallet is unlocked", async () => {
    mockInitialUrl.mockResolvedValueOnce(link("start"));
    const stopWatching = watchWalletConnectLinks();
    await flush();
    mockLinkListener({ url: link("later") });
    await flush();
    expect(mockPair).not.toHaveBeenCalled();

    const lock = openWalletConnectLinks(jest.fn());
    await flush();
    expect(mockPair.mock.calls).toEqual([[{ uri: "wc:later@2?symKey=ab" }]]);

    lock();
    openWalletConnectLinks(jest.fn())();
    await flush();
    expect(mockPair).toHaveBeenCalledTimes(1);
    stopWatching();
  });

  it("keeps the waiting link when the wallet is then opened by a link that connects nothing", async () => {
    const stopWatching = watchWalletConnectLinks();
    mockLinkListener({ url: link("site") });
    mockLinkListener({ url: "xianwallet://" });
    openWalletConnectLinks(jest.fn())();
    await flush();
    expect(mockPair.mock.calls).toEqual([[{ uri: "wc:site@2?symKey=ab" }]]);
    stopWatching();
  });

  it("opens a link at once in an unlocked wallet, and reports a failure", async () => {
    const failed = jest.fn();
    const stopWatching = watchWalletConnectLinks();
    const lock = openWalletConnectLinks(failed);
    mockPair.mockRejectedValueOnce(new Error("Pairing expired"));
    mockLinkListener({ url: link("now") });
    await flush();

    expect(mockPair).toHaveBeenCalledWith({ uri: "wc:now@2?symKey=ab" });
    expect(failed).toHaveBeenCalledWith(new Error("Pairing expired"));
    lock();
    stopWatching();
  });
});

it("sends WalletConnect no usage statistics", async () => {
  await initializeWalletConnect();
  expect(mockCore).toHaveBeenCalledWith({ projectId: "test-project", telemetryEnabled: false });
});

describe("WalletConnect request resolution", () => {
  beforeEach(() => {
    mockRespondSessionRequest.mockClear();
    mockBroadcast.mockReset();
    mockEstimateChi.mockReset();
    mockStorage.loadWalletState.mockImplementation(async () => WALLET_STATE);
    mockStorage.upsertTrustedDappPolicy.mockClear();
    mockProvider.createXianDappPolicyForRequest.mockClear();
    mockProvider.findMatchingXianDappPolicy.mockClear();
    mockActivity.makeLocalActivityTx.mockClear();
  });

  it("refuses an intent for another chain even when the WalletConnect session chain is approved", async () => {
    const id = await queueSendCall({
      contract: "currency", function: "transfer", kwargs: { to: "bob", amount: 5 },
      chi: 1000, chainId: "another-chain"
    });
    mockBroadcast.mockImplementation(async () => ({ submitted: true, admission: "accepted", finalized: false }));
    await expect(approveWalletConnectRequest(id)).rejects.toThrow("intent chain does not match");
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("does not let a rejection overtake an approval that is already executing", async () => {
    const id = await queueSendCall();
    const broadcast = deferred<unknown>();
    mockBroadcast.mockImplementation(() => broadcast.promise);

    const approval = approveWalletConnectRequest(id);
    await flush();
    expect(mockBroadcast).toHaveBeenCalledTimes(1);

    await rejectWalletConnectRequest(id);
    broadcast.resolve({ txHash: "HASH", submitted: true, admission: "accepted", finalized: false });
    await approval;

    expect(mockRespondSessionRequest).toHaveBeenCalledTimes(1);
    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, result: { txHash: "HASH", submitted: true, admission: "accepted", finalized: false } },
    });
    expect(getWalletConnectState().requests.some((request) => request.id === id)).toBe(false);
  });

  it("returns the broadcast result even if the device cannot save local activity", async () => {
    const id = await queueSendCall();
    const submission = { txHash: "HASH", submitted: true, admission: "accepted", finalized: false };
    mockBroadcast.mockImplementation(async () => submission);
    mockActivity.makeLocalActivityTx.mockReturnValueOnce({ tx_hash: submission.txHash });
    mockActivity.saveLocalActivityTx.mockImplementationOnce(async () => {
      throw new Error("local storage is full");
    });

    await approveWalletConnectRequest(id);

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, result: submission },
    });
  });

  it("tells when a site's transaction is through, not when it is only sent", async () => {
    const settled = jest.fn();
    const stop = onSiteTransactionSettled(settled);
    const receipt = deferred<unknown>();
    mockReceiptWithin.mockImplementationOnce(() => receipt.promise);
    mockBroadcast.mockImplementation(async () => ({ txHash: "SENT", submitted: true, admission: "accepted", finalized: false }));

    await approveWalletConnectRequest(await queueSendCall());
    await flush();
    expect(mockReceiptWithin).toHaveBeenLastCalledWith("SENT", 30_000);
    expect(settled).not.toHaveBeenCalled();
    receipt.resolve({ success: true });
    await flush();
    expect(settled).toHaveBeenCalledTimes(1);

    mockReceiptWithin.mockClear();
    mockBroadcast.mockImplementation(async () => ({ txHash: "DONE", submitted: true, admission: "accepted", finalized: true }));
    await approveWalletConnectRequest(await queueSendCall());
    await flush();
    expect(mockReceiptWithin).not.toHaveBeenCalled();
    expect(settled).toHaveBeenCalledTimes(2);

    stop();
    await approveWalletConnectRequest(await queueSendCall());
    await flush();
    expect(settled).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["on its way", { submitted: true, admission: "accepted", finalized: false }, "SENT"],
    ["already in a block", { submitted: false, admission: "rejected", finalized: true }, "SENT"],
    ["refused by the node", { submitted: false, admission: "unknown", finalized: false }, undefined],
  ])("tells which transaction an approval sent: %s", async (_case, outcome, txHash) => {
    mockBroadcast.mockImplementation(async () => ({ txHash: "SENT", ...outcome }));
    await expect(approveWalletConnectRequest(await queueSendCall())).resolves.toBe(txHash);
  });

  it("does not call a sent transaction failed because the site could not be told", async () => {
    mockBroadcast.mockImplementation(async () => ({ txHash: "SENT", submitted: true, admission: "accepted", finalized: false }));
    mockRespondSessionRequest.mockImplementationOnce(async () => { throw new Error("relay is away"); });
    await expect(approveWalletConnectRequest(await queueSendCall())).resolves.toBe("SENT");
    // An error would make the site send it again.
    expect(mockRespondSessionRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["asks", false],
    ["follows a rule", true],
  ])("never sends the same request twice when WalletConnect hands it over again: %s", async (_case, matched) => {
    // WalletConnect keeps a request without an answer and hands it over again at the next start.
    const again = async (id: number) => {
      mockHandlers.get("session_request")?.({ id, topic: "topic", params: {
        chainId: `xian:${MOCK_CHAIN_ID}`,
        request: { method: "xian_sendCall", params: { intent: { contract: "currency", function: "transfer", chi: 10 } } },
      } });
      await flush();
      await flush();
    };
    mockBroadcast.mockImplementation(async () => { throw new Error("the app was closed"); });
    mockRespondSessionRequest.mockImplementationOnce(async () => { throw new Error("relay is away"); });
    const id = await queueSendCall();
    await expect(approveWalletConnectRequest(id)).rejects.toThrow();
    mockProvider.findMatchingXianDappPolicy.mockImplementationOnce(() => ({ matched, policy: { id: "rule" } }));

    await again(id);

    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(queuedRequest(id)).toBeUndefined();
    expect(mockRespondSessionRequest).toHaveBeenLastCalledWith({ topic: "topic", response: {
      id, result: { submitted: true, admission: "unknown", finalized: false, txHash: "SENT" },
    } });
    mockProvider.findMatchingXianDappPolicy.mockReset().mockReturnValue({ matched: false });
  });

  it("sends although the transaction cannot be noted, or another site used the same request id", async () => {
    mockStorage.saveSentForSite.mockImplementationOnce(async () => { throw new Error("storage is full"); });
    mockSentForSites.set(`other-site:${nextRequestId}`, "OTHER");
    mockBroadcast.mockImplementation(async () => ({ txHash: "SENT", submitted: true, admission: "accepted", finalized: false }));
    await expect(approveWalletConnectRequest(await queueSendCall())).resolves.toBe("SENT");
    expect(mockStorage.loadSentForSite).toHaveBeenLastCalledWith(expect.stringMatching(/^topic:/));
  });

  it("answers once, also when the trust rule cannot be saved", async () => {
    mockProvider.createXianDappPolicyForRequest.mockReturnValueOnce({ id: "rule" });
    mockStorage.upsertTrustedDappPolicy.mockImplementationOnce(async () => { throw new Error("storage is full"); });
    mockBroadcast.mockImplementation(async () => ({ txHash: "SENT", submitted: true, admission: "accepted", finalized: false }));
    await expect(approveWalletConnectRequest(await queueSendCall(), { trust: "exact" })).resolves.toBe("SENT");
    expect(mockRespondSessionRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["cannot be reached", new Error("fetch failed")],
    ["serves another chain", new ChainMismatchError("xian-local", "xian-expected")],
  ])("still asks when the node %s and no rule can be checked", async (_case, problem) => {
    mockSigningChainId.mockImplementationOnce(async () => { throw problem; });
    await expect(queueSendCall()).resolves.toEqual(expect.any(Number));
  });

  it("records a dapp transaction whose execution failed as failed", async () => {
    const id = await queueSendCall();
    mockBroadcast.mockImplementation(async () => ({
      txHash: "FAILED",
      submitted: true, admission: "accepted",
      finalized: true,
      receipt: { success: false, message: "AssertionError('Not enough coins to send.')" },
    }));

    await approveWalletConnectRequest(id);

    expect(mockActivity.makeLocalActivityTx).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txHash: "FAILED",
        executionFailed: true,
        message: "AssertionError('Not enough coins to send.')",
      })
    );
  });

  it("refuses a request when the RPC serves another chain than configured", async () => {
    const id = await queueSendCall();
    mockSigningChainId.mockImplementationOnce(async () => {
      throw new ChainMismatchError("xian-local", "xian-expected");
    });

    await expect(approveWalletConnectRequest(id)).rejects.toThrow("Nothing was signed");

    expect(mockBroadcast).not.toHaveBeenCalled();
    expect(mockRespondSessionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ response: expect.objectContaining({ id, error: expect.anything() }) })
    );
  });

  it.each([
    ["sends for the configured chain", [{ id: "net", chainId: MOCK_CHAIN_ID }], null],
    ["refuses without a configured chain", [{ id: "net" }], "wallet chain is unavailable"],
  ])("when the RPC chain cannot be read, %s", async (_case, networkPresets, error) => {
    const id = await queueSendCall();
    mockSigningChainId.mockImplementationOnce(async () => {
      throw new Error("RPC down");
    });
    mockController.loadUnlockedWalletMaterial.mockImplementationOnce((async () => ({
      state: { ...WALLET_STATE, activeNetworkId: "net", networkPresets },
      privateKey: "11".repeat(32),
    })) as never);
    mockBroadcast.mockImplementation(async () => ({ txHash: "H", submitted: true, admission: "accepted", finalized: false }));

    const approval = approveWalletConnectRequest(id);

    if (error) {
      await expect(approval).rejects.toThrow(error);
      expect(mockBroadcast).not.toHaveBeenCalled();
    } else {
      await approval;
      expect(mockBroadcast).toHaveBeenCalledTimes(1);
    }
  });

  it.each([
    [
      "an async broadcast without admission evidence as pending",
      { txHash: "ASYNC", submitted: true, mode: "async", admission: "unknown", finalized: false },
      { admission: "unknown", executionFailed: false, finalized: false },
    ],
    [
      "a finalized commit with failed execution and no message",
      { txHash: "C", mode: "commit", submitted: true, admission: "accepted", finalized: true, receipt: { success: false } },
      { executionFailed: true, finalized: true, message: undefined },
    ],
    [
      "a commit broadcast awaiting finality",
      { txHash: "P", mode: "commit", submitted: true, admission: "accepted", finalized: false },
      { executionFailed: false, finalized: false, message: undefined },
    ],
    [
      "a successful receipt that carries a message",
      { txHash: "S", submitted: true, admission: "accepted", finalized: true, receipt: { success: true, message: "note" } },
      { executionFailed: false, message: undefined },
    ],
  ])("records %s", async (_case, submission, recorded) => {
    const id = await queueSendCall();
    mockBroadcast.mockImplementation(async () => submission);

    await approveWalletConnectRequest(id);

    expect(mockActivity.makeLocalActivityTx).toHaveBeenLastCalledWith(expect.objectContaining(recorded));
  });

  it("returns the mempool refusal without journaling the echoed hash", async () => {
    const id = await queueSendCall();
    const result = { txHash: "POOL", submitted: false, admission: "unknown", finalized: false };
    mockBroadcast.mockImplementation(async () => result);

    await approveWalletConnectRequest(id);

    expect(mockActivity.makeLocalActivityTx).not.toHaveBeenCalled();
    expect(mockRespondSessionRequest).toHaveBeenCalledWith({ topic: "topic", response: { id, result } });
  });

  it("executes a request once when approval is triggered twice", async () => {
    const id = await queueSendCall();
    const broadcast = deferred<unknown>();
    mockBroadcast.mockImplementation(() => broadcast.promise);

    const first = approveWalletConnectRequest(id);
    const second = approveWalletConnectRequest(id);
    await expect(second).rejects.toThrow("already being processed");
    broadcast.resolve({ txHash: "HASH", submitted: true, admission: "accepted", finalized: false });
    await first;

    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockRespondSessionRequest).toHaveBeenCalledTimes(1);
  });

  it("does not execute a request whose rejection is being sent", async () => {
    const id = await queueSendCall();
    const response = deferred<undefined>();
    mockRespondSessionRequest.mockImplementationOnce(() => response.promise);

    const rejection = rejectWalletConnectRequest(id);
    await expect(approveWalletConnectRequest(id)).rejects.toThrow("already being processed");
    response.resolve(undefined);
    await rejection;

    expect(mockBroadcast).not.toHaveBeenCalled();
    expect(mockRespondSessionRequest).toHaveBeenCalledTimes(1);
  });

  it("answers the dapp with the execution error and drops the request", async () => {
    const id = await queueSendCall();
    mockBroadcast.mockImplementation(async () => {
      throw new Error("broadcast failed");
    });

    await expect(approveWalletConnectRequest(id, { trust: "exact" })).rejects.toThrow(
      "broadcast failed"
    );

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, error: "broadcast failed" },
    });
    expect(getWalletConnectState().requests.some((request) => request.id === id)).toBe(false);
  });

  it("refuses to approve a request that is not pending", async () => {
    await initializeWalletConnect();

    await expect(approveWalletConnectRequest(424242)).rejects.toThrow(
      "WalletConnect request not found"
    );
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  function queuedRequest(id: number) {
    return getWalletConnectState().requests.find((request) => request.id === id);
  }

  // A chi-less send-call is simulated before the user is asked; one that
  // fails is answered with the failure and never queued for approval.
  it("answers a send-call whose simulation fails with the failure, without asking", async () => {
    mockEstimateChi.mockImplementation(async () => {
      throw new SimulationFailedError({ estimated: 130, supply: 132 }, "AssertionError('Not enough coins to send.')");
    });
    mockRespondSessionRequest.mockClear();

    await expect(
      queueSendCall({ contract: "currency", function: "transfer", kwargs: { to: "bob" } })
    ).rejects.toThrow("request was not queued");

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: expect.objectContaining({
        error: expect.stringContaining("This transaction would fail: Not enough coins to send."),
      }),
    });
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  // A site-chosen chi is kept; its simulation only lets the approval say
  // what the limit's unused chi costs (half of it is charged).
  it("simulates a send-call whose site chose the chi and keeps that chi", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 312, supply: 314 }));

    const id = await queueSendCall({ contract: "currency", function: "transfer", kwargs: { to: "bob" }, chi: 50_000 });

    const queued = queuedRequest(id);
    expect((queued?.request.params as { intent: { chi?: number } }).intent.chi).toBe(50_000);
    expect(queued?.chi).toBe("50000");
    expect(queued?.chiEstimate).toEqual({ estimated: 312, supply: 314 });
  });

  it("still asks about a site-chosen chi whose simulation fails, without an estimate", async () => {
    mockEstimateChi.mockImplementation(async () => {
      throw new SimulationFailedError({ estimated: 130, supply: 132 }, "AssertionError('x')");
    });

    const id = await queueSendCall({ contract: "currency", function: "transfer", kwargs: {}, chi: 900 });

    expect(queuedRequest(id)?.chi).toBe("900");
    expect(queuedRequest(id)?.chiEstimate).toBeUndefined();
  });

  it("estimates chi for a send-call before asking the user", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 777, supply: 779 }));

    const id = await queueSendCall({ contract: "currency", function: "transfer", kwargs: { to: "bob" } });

    expect(mockEstimateChi).toHaveBeenCalledWith({
      sender: MOCK_ACCOUNT,
      contract: "currency",
      function: "transfer",
      kwargs: { to: "bob" },
    });
    const queued = queuedRequest(id);
    expect((queued?.request.params as { intent: { chi?: number } }).intent.chi).toBe(779);
    expect(queued?.chi).toBe("779");
    expect(queued?.trustSuggestion).toBeDefined();
  });

  it("offers and creates no trust rule when chi could not be estimated", async () => {
    mockEstimateChi.mockImplementation(async () => {
      throw new Error("simulation unavailable");
    });
    mockBroadcast.mockImplementation(async () => ({ submitted: true, admission: "accepted", finalized: false }));
    const id = await queueSendCall({ contract: "currency", function: "transfer", kwargs: {} });

    expect(queuedRequest(id)?.trustSuggestion).toBeUndefined();
    expect(queuedRequest(id)?.chi).toBeNull();
    expect(
      (queuedRequest(id)?.request.params as { intent: Record<string, unknown> }).intent
    ).not.toHaveProperty("chi");
    await approveWalletConnectRequest(id, { trust: "any" });

    expect(mockProvider.createXianDappPolicyForRequest).not.toHaveBeenCalled();
    expect(mockStorage.upsertTrustedDappPolicy).not.toHaveBeenCalled();
  });

  it("creates a trust rule for an approved request with chi", async () => {
    mockBroadcast.mockImplementation(async () => ({ submitted: true, admission: "accepted", finalized: false }));
    const id = await queueSendCall();

    const policy = { id: "rule-1", maxChi: 5000 };
    mockProvider.createXianDappPolicyForRequest.mockImplementationOnce((() => policy) as never);

    await approveWalletConnectRequest(id, { trust: "exact" });

    expect(mockProvider.createXianDappPolicyForRequest).toHaveBeenCalledWith(
      expect.objectContaining({ argumentScope: "exact", origin: expect.any(String) })
    );
    const [{ now, expiresAt }] = mockProvider.createXianDappPolicyForRequest.mock.calls[0] as [
      { now: number; expiresAt: number },
    ];
    expect(expiresAt - now).toBe(30 * 24 * 60 * 60 * 1000);
    expect(mockStorage.upsertTrustedDappPolicy).toHaveBeenCalledWith(policy);
  });

  it("queues a request for review while the wallet is locked", async () => {
    mockController.loadUnlockedWalletMaterial.mockImplementationOnce(async () => null);

    const id = await queueSendCall();

    expect(getWalletConnectState().requests.some((request) => request.id === id)).toBe(true);
    expect(mockProvider.findMatchingXianDappPolicy).not.toHaveBeenCalled();
  });

  it("answers, without queueing, a request whose session lapses while chi is estimated", async () => {
    mockPolicy.authorizeXianWalletConnectRequest
      .mockImplementationOnce(() => ({ account: MOCK_ACCOUNT, chainId: MOCK_CHAIN_ID }))
      .mockImplementationOnce(() => {
        throw new Error("session no longer authorizes this chain");
      });
    await initializeWalletConnect();
    const id = nextRequestId++;
    mockHandlers.get("session_request")?.({
      id,
      topic: "topic",
      params: {
        chainId: `xian:${MOCK_CHAIN_ID}`,
        request: { method: "xian_sendCall", params: { intent: { contract: "currency", function: "transfer", kwargs: {}, chi: 1000 } } },
      },
    });
    for (let attempt = 0; attempt < 20 && mockRespondSessionRequest.mock.calls.length === 0; attempt += 1) {
      await flush();
    }
    await flush();

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, error: "session no longer authorizes this chain" },
    });
    expect(getWalletConnectState().requests.some((request) => request.id === id)).toBe(false);
  });

  it("ignores stored trust rules that have no chi cap", async () => {
    const capped = { id: "capped", maxChi: 5000 };
    mockController.loadUnlockedWalletMaterial.mockImplementationOnce(async () => ({
      state: { ...WALLET_STATE, trustedDappPolicies: [{ id: "uncapped" }, capped] },
      privateKey: "11".repeat(32),
    }));

    await queueSendCall();

    expect(mockProvider.findMatchingXianDappPolicy).toHaveBeenCalledWith(
      [capped],
      expect.anything(),
      expect.anything()
    );
  });

  it("estimates chi for array-wrapped params and keeps them wrapped", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 42, supply: 44 }));

    const id = await queueSendCall({ contract: "currency", function: "transfer" }, undefined, true);

    expect(queuedRequest(id)?.request.params).toEqual([
      { intent: { contract: "currency", function: "transfer", chi: 44 } },
    ]);
  });

  it.each([0, 1.5, Number.MAX_SAFE_INTEGER + 2])(
    "leaves chi unset when the estimate is unusable (%s)",
    async (estimated) => {
      mockEstimateChi.mockImplementation(async () => ({ estimated, supply: estimated + 2 }));

      const id = await queueSendCall({ contract: "currency", function: "transfer", kwargs: {} });

      expect(queuedRequest(id)?.chi).toBeNull();
    }
  );

  it("does not estimate without a wallet or a named contract function", async () => {
    mockStorage.loadWalletState.mockImplementation(async () => null);
    const first = await queueSendCall({ contract: "currency", function: "transfer" });
    mockStorage.loadWalletState.mockImplementation(async () => WALLET_STATE);
    const second = await queueSendCall({ contract: 5, function: "transfer" });

    expect(mockEstimateChi).not.toHaveBeenCalled();
    expect(queuedRequest(first)?.chi).toBeNull();
    expect(queuedRequest(second)?.chi).toBeNull();
  });

  it("answers a request that matches a capped trust rule without queueing it", async () => {
    mockBroadcast.mockImplementation(async () => ({ txHash: "AUTO", submitted: true, admission: "accepted", finalized: false }));
    mockProvider.findMatchingXianDappPolicy.mockImplementationOnce(() => ({
      matched: true,
      policy: { id: "rule" },
    }));
    await initializeWalletConnect();
    const id = nextRequestId++;
    mockHandlers.get("session_request")?.({
      id,
      topic: "topic",
      params: {
        chainId: `xian:${MOCK_CHAIN_ID}`,
        request: { method: "xian_sendCall", params: { intent: { contract: "currency", function: "transfer", chi: 10 } } },
      },
    });
    for (let attempt = 0; attempt < 20 && mockRespondSessionRequest.mock.calls.length === 0; attempt += 1) {
      await flush();
    }

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, result: { txHash: "AUTO", submitted: true, admission: "accepted", finalized: false } },
    });
    expect(mockStorage.touchTrustedDappPolicy).toHaveBeenCalledWith("rule");
    expect(queuedRequest(id)).toBeUndefined();
  });

  async function queueRequest(request: Record<string, unknown>): Promise<number> {
    await initializeWalletConnect();
    const id = nextRequestId++;
    mockHandlers.get("session_request")?.({
      id,
      topic: "topic",
      params: { chainId: `xian:${MOCK_CHAIN_ID}`, request },
    });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await flush();
      if (queuedRequest(id)) return id;
    }
    throw new Error("request was not queued");
  }

  it("keeps the chi a request already carries and estimates nothing for a non-call", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 2, supply: 4 }));
    const chi = await queueSendCall({ contract: "currency", function: "transfer", chi: 5 });
    const chiSupplied = await queueSendCall({ contract: "currency", function: "transfer", chiSupplied: 6 });
    const message = await queueRequest({ method: "xian_signMessage", params: { message: "hi" } });

    expect(queuedRequest(chi)?.chi).toBe("5");
    expect(queuedRequest(chiSupplied)?.chi).toBe("6");
    // Only the two calls are simulated (to tell what their unused chi costs).
    expect(mockEstimateChi).toHaveBeenCalledTimes(2);
    expect(queuedRequest(message)?.chi).toBeUndefined();
    expect(queuedRequest(message)?.trustSuggestion).toBeUndefined();
  });

  it("accepts the smallest positive chi estimate", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 1, supply: 3 }));

    const id = await queueSendCall({ contract: "currency", function: "transfer" });

    expect(queuedRequest(id)?.chi).toBe("3");
  });

  it("approves a non-transaction request with trust requested but creates no rule", async () => {
    const id = await queueRequest({ method: "xian_signMessage", params: { message: "hi" } });

    await approveWalletConnectRequest(id, { trust: "exact" });

    expect(mockRespondSessionRequest).toHaveBeenCalledWith({
      topic: "topic",
      response: { id, result: "signature" },
    });
    expect(mockProvider.createXianDappPolicyForRequest).not.toHaveBeenCalled();
  });

  it("drops an expired request", async () => {
    const id = await queueSendCall();

    mockHandlers.get("session_request_expire")?.({ id });

    expect(queuedRequest(id)).toBeUndefined();
  });

  it("carries domain verification into request summaries", async () => {
    const id = await queueSendCall(undefined, {
      verified: { origin: "https://evil.example", validation: "INVALID", verifyUrl: "" },
    });

    expect(queuedRequest(id)?.verification).toEqual({
      status: "mismatch",
      origin: "https://evil.example",
    });
  });
});

describe("sessions of a wallet that is gone", () => {
  const ended = () => mockDisconnectSession.mock.calls.map(([{ topic }]) => topic);

  beforeEach(() => {
    mockDisconnectSession.mockReset();
    mockDisconnectSession.mockImplementation(async () => undefined);
    mockOtherSessions = { "old-1": { topic: "old-1" }, "old-2": { topic: "old-2" } };
  });
  afterEach(() => { mockOtherSessions = {}; });

  it("all end once no wallet is stored, also when one of them cannot be told", async () => {
    mockStorage.loadWalletState.mockImplementation(async () => null);
    mockDisconnectSession.mockImplementationOnce(async () => { throw new Error("relay is away"); });
    await endOrphanedSessions();
    expect(ended()).toEqual(["old-1", "old-2", "topic"]);
  });

  it("end when another wallet took its place, and those of that wallet stay", async () => {
    mockStorage.loadWalletState.mockImplementation(async () => ({ ...WALLET_STATE, connectedOrigins: ["wc:topic"] }));
    await endOrphanedSessions();
    expect(ended()).toEqual(["old-1", "old-2"]);
  });

  it("end at the next start if the app was offline or closed meanwhile", async () => {
    const handlers = [...mockHandlers];
    await jest.isolateModulesAsync(async () => {
      jest.requireMock<Record<string, jest.Mock>>("../storage").loadWalletState!
        .mockImplementation(async () => ({ ...WALLET_STATE, connectedOrigins: ["wc:topic"] }));
      await (require("../walletconnect") as typeof import("../walletconnect")).initializeWalletConnect();
      await flush();
    });
    handlers.forEach(([event, handler]) => mockHandlers.set(event, handler));
    expect(ended()).toEqual(["old-1", "old-2"]);
  });

  it("stay when the wallet cannot be read", async () => {
    mockStorage.loadWalletState.mockImplementation(async () => { throw new Error("storage is busy"); });
    await expect(endOrphanedSessions()).rejects.toThrow("storage is busy");
    expect(ended()).toEqual([]);
  });
});

describe("WalletConnect proposal resolution", () => {
  let nextProposalId = 500;

  beforeEach(() => {
    mockApproveSession.mockReset();
    mockRejectSession.mockReset();
    mockRejectSession.mockImplementation(async () => undefined);
    mockStorage.loadWalletState.mockImplementation(async () => WALLET_STATE);
    mockPolicy.buildXianApprovedNamespaces!.mockReturnValue(granted(MOCK_CHAIN_ID));
  });

  const granted = (chainId: string) => ({
    xian: { chains: [`xian:${chainId}`], methods: ["xian_sendCall"], events: [], accounts: [] },
  });

  async function queueProposal(
    verifyContext?: unknown,
    metadata: Record<string, unknown> = { name: "Dapp", url: "https://app.example", icons: ["icon-a", "icon-b"] }
  ): Promise<number> {
    await initializeWalletConnect();
    const id = nextProposalId++;
    mockHandlers.get("session_proposal")?.({
      id,
      verifyContext,
      params: {
        id,
        proposer: {
          metadata,
        },
        requiredNamespaces: {
          xian: { chains: [`xian:${MOCK_CHAIN_ID}`], methods: ["xian_sendCall"] },
          [`xian:${MOCK_CHAIN_ID}`]: { methods: ["xian_signMessage"] },
        },
      },
    });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await flush();
      if (getWalletConnectState().proposals.some((proposal) => proposal.id === id)) {
        return id;
      }
    }
    throw new Error("proposal was not queued");
  }

  it("refuses to connect to a network other than the one shown", async () => {
    const id = await queueProposal();
    mockPolicy.buildXianApprovedNamespaces!.mockReturnValue(granted("xian-other"));

    await expect(approveWalletConnectProposal(id)).rejects.toThrow("network changed");
    expect(mockApproveSession).not.toHaveBeenCalled();
  });

  it("shows the chains and methods that approving a proposal grants", async () => {
    const id = await queueProposal();

    expect(getWalletConnectState().proposals.find((proposal) => proposal.id === id)).toMatchObject({
      name: "Dapp",
      url: "https://app.example",
      icon: "icon-a",
      chains: [`xian:${MOCK_CHAIN_ID}`],
      methods: ["xian_sendCall"],
      verification: { status: "unverified" },
    });
  });

  it("summarizes a proposal whose dapp names no icon", async () => {
    const id = await queueProposal(undefined, { name: "Dapp", url: "https://app.example" });

    const proposal = getWalletConnectState().proposals.find((entry) => entry.id === id);
    expect(proposal?.name).toBe("Dapp");
    expect(proposal?.icon).toBeUndefined();
  });

  it("rejects a proposal the wallet cannot serve", async () => {
    mockStorage.loadWalletState.mockImplementation(async () => null);
    await initializeWalletConnect();
    const id = nextProposalId++;
    mockHandlers.get("session_proposal")?.({
      id,
      params: { id, proposer: { metadata: {} }, requiredNamespaces: {} },
    });
    for (let attempt = 0; attempt < 20 && mockRejectSession.mock.calls.length === 0; attempt += 1) {
      await flush();
    }

    expect(mockRejectSession).toHaveBeenCalledWith({ id, reason: expect.anything() });
    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(false);
  });

  it("drops an expired proposal", async () => {
    const id = await queueProposal();

    mockHandlers.get("proposal_expire")?.({ id });

    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(false);
  });

  it("shows whether the proposing domain was verified", async () => {
    const id = await queueProposal({
      verified: { origin: "https://app.example", validation: "VALID", verifyUrl: "", isScam: true },
    });

    expect(
      getWalletConnectState().proposals.find((proposal) => proposal.id === id)?.verification
    ).toEqual({ status: "scam", origin: "https://app.example" });
  });

  it("approves a proposal once and ignores a rejection while approving", async () => {
    const id = await queueProposal();
    const approval = deferred<{ topic: string }>();
    mockApproveSession.mockImplementation(() => approval.promise);

    const first = approveWalletConnectProposal(id);
    const second = approveWalletConnectProposal(id);
    await expect(second).rejects.toThrow("already being processed");
    await rejectWalletConnectProposal(id);
    approval.resolve({ topic: "new-topic" });
    await first;

    expect(mockApproveSession).toHaveBeenCalledTimes(1);
    expect(mockRejectSession).not.toHaveBeenCalled();
    const update = mockStorage.updateWalletState!.mock.calls.at(-1)![0] as (state: object) => object;
    expect(update({ connectedOrigins: ["wc:old"] })).toMatchObject({ connectedOrigins: ["wc:old", "wc:new-topic"] });
    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(false);
  });

  it("knows since when an app is connected", async () => {
    await initializeWalletConnect();
    expect(getWalletConnectState().sessions).toEqual([expect.objectContaining({ topic: "topic", connectedAt: APPROVED_AT })]);
  });

  it("ends the connections a new one replaces, once the new one stands", async () => {
    const order: string[] = [];
    mockApproveSession.mockImplementation(async () => { order.push("approved"); return { topic: "new-topic" }; });
    mockDisconnectSession.mockImplementation(async ({ topic }) => { order.push(`ended ${topic}`); });

    await approveWalletConnectProposal(await queueProposal(), ["old-1", "old-2"]);
    expect(order).toEqual(["approved", "ended old-1", "ended old-2"]);

    order.length = 0;
    await approveWalletConnectProposal(await queueProposal());
    expect(order).toEqual(["approved"]);

    order.length = 0;
    mockApproveSession.mockImplementation(async () => { throw new Error("relay is away"); });
    await expect(approveWalletConnectProposal(await queueProposal(), ["old-1"])).rejects.toThrow("relay is away");
    expect(order).toEqual([]);
  });

  it("counts as connected when a connection it replaces cannot be told", async () => {
    mockApproveSession.mockImplementation(async () => ({ topic: "new" }));
    mockDisconnectSession.mockClear();
    mockDisconnectSession.mockImplementationOnce(async () => { throw new Error("relay is away"); });
    await approveWalletConnectProposal(await queueProposal(), ["old-1", "old-2"]);
    expect(mockDisconnectSession.mock.calls.map(([{ topic }]) => topic)).toEqual(["old-1", "old-2"]);
  });

  it("rejects a pending proposal the user declines and forgets it", async () => {
    const id = await queueProposal();

    await rejectWalletConnectProposal(id);
    await rejectWalletConnectProposal(id);

    expect(mockRejectSession).toHaveBeenCalledTimes(1);
    expect(mockRejectSession).toHaveBeenCalledWith({ id, reason: expect.anything() });
    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(false);
  });

  it("keeps a declined proposal answerable when sending the rejection fails", async () => {
    const id = await queueProposal();
    mockRejectSession.mockImplementationOnce(async () => {
      throw new Error("relay offline");
    });

    await expect(rejectWalletConnectProposal(id)).rejects.toThrow("relay offline");
    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(true);

    await rejectWalletConnectProposal(id);
    expect(mockRejectSession).toHaveBeenCalledTimes(2);
    expect(getWalletConnectState().proposals.some((proposal) => proposal.id === id)).toBe(false);
  });

  it("refuses to approve a proposal that is not pending", async () => {
    await queueProposal();

    await expect(approveWalletConnectProposal(987654)).rejects.toThrow(
      "WalletConnect proposal not found"
    );
    expect(mockApproveSession).not.toHaveBeenCalled();
  });
});

