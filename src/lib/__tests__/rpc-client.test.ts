import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockGetChainId = jest.fn() as jest.Mock;
const mockGetTokenMetadata = jest.fn() as jest.Mock;
const mockGetBalance = jest.fn() as jest.Mock;
const mockGetTokenBalances = jest.fn() as jest.Mock;
const mockGetContractMethods = jest.fn() as jest.Mock;
const mockGetState = jest.fn() as jest.Mock;
const mockCall = jest.fn() as jest.Mock;
const mockEstimateChi = jest.fn() as jest.Mock;
const mockBuildTx = jest.fn() as jest.Mock;
const mockSignTx = jest.fn() as jest.Mock;
const mockBroadcastTx = jest.fn() as jest.Mock;
const mockSendTx = jest.fn() as jest.Mock;
const mockWaitForTx = jest.fn() as jest.Mock;
jest.mock("@xian-tech/client", () => ({
  ...jest.requireActual<typeof import("@xian-tech/client")>("@xian-tech/client"),
  Ed25519Signer: class {
    address: string;

    constructor(privateKey: string) {
      this.address = `addr-${privateKey.slice(0, 8)}`;
    }
  },
  XianClient: class {
    constructor(_opts: { rpcUrl: string }) {}

    getChainId = mockGetChainId;
    getTokenMetadata = mockGetTokenMetadata;
    getBalance = mockGetBalance;
    getTokenBalances = mockGetTokenBalances;
    getContractMethods = mockGetContractMethods;
    getState = mockGetState;
    call = mockCall;
    estimateChi = mockEstimateChi;
    buildTx = mockBuildTx;
    signTx = mockSignTx;
    broadcastTx = mockBroadcastTx;
    sendTx = mockSendTx;
    waitForTx = mockWaitForTx;
  }
}));

jest.mock("../wallet-controller", () => ({
  loadUnlockedWalletMaterial: async () => ({ privateKey: "11".repeat(32), state: { publicKey: "addr-11111111" } }),
  signWalletTransaction: (...args: unknown[]) => mockSignTx(...args.slice(2))
}));

import { XianRpcClient, chiToSupply } from "../rpc-client";
import { SimulationFailedError } from "../simulation";

describe("chiToSupply", () => {
  it("supplies the chi the estimate carries", () => {
    expect(chiToSupply({ estimated: 1000, supply: 1002 })).toBe(1002);
  });

  it("refuses to guess a budget without a simulation", () => {
    expect(() => chiToSupply(null)).toThrow("simulated");
    expect(() => chiToSupply(undefined)).toThrow("simulated");
  });
});

// A node answers a question about a contract it does not have with nothing.
describe("a contract the network does not have", () => {
  const rpc = new XianRpcClient("http://127.0.0.1:26657");
  const nameless = { name: null, symbol: null, logoUrl: null, logoSvg: null };
  beforeEach(() => {
    mockGetBalance.mockImplementation(async () => null);
    mockGetTokenMetadata.mockImplementation(async () => nameless);
  });

  it("has no balance and is no token", async () => {
    mockGetContractMethods.mockImplementation(async () => []);
    await expect(rpc.getBalanceResult("me", "con_nope")).resolves.toMatchObject({ balance: null, status: "not_found" });
    await expect(rpc.getTokenMetadata("con_nope")).rejects.toThrow("Module con_nope not found");
  });

  it("differs from one that has said nothing about itself", async () => {
    mockGetContractMethods.mockImplementation(async () => [{ name: "transfer", arguments: [] }]);
    await expect(rpc.getBalanceResult("me", "con_plain")).resolves.toEqual({ contract: "con_plain", balance: "0", status: "available" });
    await expect(rpc.getTokenMetadata("con_plain")).resolves.toEqual(nameless);
  });

  it("is not what an unreachable network has", async () => {
    mockGetContractMethods.mockImplementation(async () => { throw new Error("offline"); });
    await expect(rpc.getBalanceResult("me", "con_rose")).resolves.toMatchObject({ balance: null, status: "unknown" });
  });
});

describe("XianRpcClient", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockGetChainId.mockReset();
    mockGetChainId.mockImplementation(async () => "xian-local");
    mockGetTokenMetadata.mockReset();
    mockGetBalance.mockReset();
    mockGetContractMethods.mockReset();
    mockGetState.mockReset();
    mockCall.mockReset();
    mockEstimateChi.mockReset();
    mockBuildTx.mockReset();
    mockSignTx.mockReset();
    mockBroadcastTx.mockReset();
    mockSendTx.mockReset();
    mockSendTx.mockImplementation(async () => mockBroadcastTx());
    mockWaitForTx.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("delegates canonical build/sign/broadcast flow to xian-js", async () => {
    mockBuildTx.mockImplementation(async () => ({
      payload: {
        sender: "addr-11111111",
        contract: "currency",
        function: "transfer",
        kwargs: { to: "alice", amount: 9007199254740993n },
        chi_supplied: 75_000,
        nonce: 7
      }
    }));
    mockSignTx.mockImplementation(async () => ({
      payload: { nonce: 7 },
      metadata: { signature: "sig" }
    }));
    mockBroadcastTx.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: false,
      txHash: "ABC123"
    }));
    mockWaitForTx.mockImplementation(async () => ({
      success: true,
      txHash: "ABC123"
    }));

    const client = new XianRpcClient("http://127.0.0.1:26657");
    const result = await client.sendTransaction({
      privateKey: "11".repeat(32),
      contract: "currency",
      function: "transfer",
      kwargs: { to: "alice", amount: 9007199254740993n },
      chi: 75_000
    });

    expect(mockSendTx).toHaveBeenCalledWith({
      sender: "addr-11111111",
      signer: expect.objectContaining({ signTransaction: expect.any(Function) }),
      chainId: "xian-local",
      contract: "currency",
      function: "transfer",
      kwargs: { to: "alice", amount: 9007199254740993n },
      chi: 75_000,
      onPreparedTransaction: expect.any(Function),
      mode: "checktx"
    });
    expect(mockWaitForTx).toHaveBeenCalledWith("ABC123", {
      timeoutMs: 10_000,
      pollIntervalMs: 1_000
    });
    expect(result).toEqual({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "ABC123",
      message: undefined
    });
  });

  it("reports the simulated chi and the chi to supply: the estimate plus the margin", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657");
    const request = { sender: "a".repeat(64), contract: "currency", function: "transfer", kwargs: {} };

    mockEstimateChi.mockImplementationOnce(async () => ({ estimated: 1000, simulation: { chi_used: 1000 } }));
    await expect(client.estimateChi(request)).resolves.toEqual({ estimated: 1000, supply: 1002 });
  });

  it("supplies the larger margin for claiming a validator withdrawal", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657");
    const withdrawal = { sender: "a".repeat(64), contract: "validators", function: "claim_unbond", kwargs: {} };

    mockEstimateChi.mockImplementationOnce(async () => ({ estimated: 1000, simulation: { chi_used: 1000 } }));
    await expect(client.estimateChi(withdrawal)).resolves.toEqual({ estimated: 1000, supply: 1120 });
  });

  it("caps the chi to supply at the transaction limit and refuses an estimate above it", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657");
    const request = { sender: "a".repeat(64), contract: "currency", function: "transfer", kwargs: {} };

    mockEstimateChi.mockImplementationOnce(async () => ({ estimated: 199_999, simulation: {} }));
    await expect(client.estimateChi(request)).resolves.toEqual({ estimated: 199_999, supply: 200_000 });
    mockEstimateChi.mockImplementationOnce(async () => ({ estimated: 200_001, simulation: {} }));
    await expect(client.estimateChi(request)).rejects.toThrow(/exceeds the per-transaction limit/);
  });

  // The simulator answers a failing call with status 1 and its chi; sending
  // it anyway executes, fails and pays that chi.
  it("refuses an estimate whose simulation fails, keeping its chi and reason", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657");
    const request = { sender: "a".repeat(64), contract: "currency", function: "transfer", kwargs: {} };
    mockEstimateChi.mockImplementationOnce(async () => ({
      estimated: 130,
      simulation: { status: 1, chi_used: 130, result: "AssertionError('Not enough coins to send.')" }
    }));

    const failure = await client.estimateChi(request).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SimulationFailedError);
    expect(failure).toMatchObject({
      message: "This transaction would fail: Not enough coins to send.",
      estimated: 130,
      supply: 132,
      failure: "AssertionError('Not enough coins to send.')"
    });
  });

  // A network configured with a chain id is the user's statement of which
  // chain they sign for; an RPC serving another chain must not get signatures.
  it("refuses to build or send a transaction when the RPC serves another chain than configured", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657", { expectedChainId: "xian-expected" });
    mockGetChainId.mockImplementation(async () => "xian-local");
    const call = { sender: "a".repeat(64), contract: "currency", function: "transfer", kwargs: {} };
    const mismatch = "This node runs chain xian-local, but the network is set to xian-expected. Nothing was signed.";

    await expect(client.signingChainId()).rejects.toThrow(mismatch);
    await expect(client.buildTransaction(call)).rejects.toThrow(mismatch);
    await expect(client.sendTransaction({ ...call, privateKey: "11".repeat(32), chi: 500 })).rejects.toThrow(mismatch);
    expect(mockBuildTx).not.toHaveBeenCalled();
  });

  it("builds for the configured chain when the RPC serves it", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657", { expectedChainId: "xian-expected" });
    mockGetChainId.mockImplementation(async () => "xian-expected");
    mockBuildTx.mockImplementation(async () => ({ payload: {} }));

    await client.buildTransaction({ sender: "a".repeat(64), contract: "currency", function: "transfer", kwargs: {} });

    expect(mockBuildTx).toHaveBeenCalledWith(expect.objectContaining({ chainId: "xian-expected" }));
  });

  it("rejects a conflicting explicit chain on an automatic call", async () => {
    const client = new XianRpcClient("http://127.0.0.1:26657");
    await expect(client.sendCall({
      privateKey: "11".repeat(32), chainId: "another-chain",
      contract: "currency", function: "transfer", kwargs: {}, chi: 500
    })).rejects.toThrow("set to another-chain");
    expect(mockSendTx).not.toHaveBeenCalled();
  });

  it("retains the signed hash as pending when both the broadcast reply and receipt are unavailable", async () => {
    mockSendTx.mockImplementation(async (request: unknown) => {
      const { onPreparedTransaction } = request as { onPreparedTransaction?: (tx: { txHash: string }) => Promise<void> };
      await onPreparedTransaction?.({ txHash: "LOCAL" });
      throw new Error("connection interrupted");
    });
    const outcome = await sendWith({}, async () => { throw new Error("receipt unavailable"); });
    expect(mockWaitForTx).toHaveBeenCalledWith("LOCAL", expect.any(Object));
    expect(outcome).toMatchObject({
      submitted: true, admission: "unknown", finalized: false, txHash: "LOCAL"
    });
  });

  it("returns submission failures without fabricating a receipt", async () => {
    mockBuildTx.mockImplementation(async () => ({ payload: { nonce: 1 } }));
    mockSignTx.mockImplementation(async () => ({
      payload: { nonce: 1 },
      metadata: { signature: "sig" }
    }));
    mockBroadcastTx.mockImplementation(async () => ({
      submitted: false,
      admission: "unknown",
      finalized: false,
      txHash: "NOPE",
      message: "rejected"
    }));

    const client = new XianRpcClient("http://127.0.0.1:26657");
    const result = await client.sendTransaction({
      privateKey: "11".repeat(32),
      contract: "currency",
      function: "transfer",
      kwargs: { to: "alice", amount: 5 },
      chi: 50_000
    });

    expect(mockWaitForTx).not.toHaveBeenCalled();
    expect(result).toEqual({
      submitted: false,
      admission: "unknown",
      finalized: false,
      txHash: "NOPE",
      message: "rejected"
    });
  });

  async function sendWith(submission: Record<string, unknown>, receipt?: () => Promise<unknown>) {
    mockBuildTx.mockImplementation(async () => ({ payload: { nonce: 1 } }));
    mockSignTx.mockImplementation(async () => ({ payload: { nonce: 1 }, metadata: { signature: "sig" } }));
    mockBroadcastTx.mockImplementation(async () => ({ finalized: false, ...submission }));
    if (receipt) mockWaitForTx.mockImplementation(receipt);
    const client = new XianRpcClient("http://127.0.0.1:26657");
    return client.sendTransaction({
      privateKey: "11".repeat(32),
      contract: "currency",
      function: "transfer",
      kwargs: { to: "alice", amount: 5 },
      chi: 50_000
    });
  }

  it.each([
    [
      "a CheckTx rejection",
      { submitted: true, admission: "rejected", txHash: "REJ", message: "Transfer amount exceeds balance" },
      undefined,
      { submitted: true, admission: "rejected", finalized: false, txHash: "REJ", message: "Transfer amount exceeds balance" }
    ],
    [
      "an executed failure",
      { submitted: true, admission: "accepted", txHash: "FAIL" },
      async () => ({ success: false, message: "Out of chi." }),
      { submitted: true, admission: "accepted", finalized: true, executionFailed: true, txHash: "FAIL", message: "Out of chi." }
    ],
    [
      "an executed failure returned as a decoded VM result",
      { submitted: true, admission: "accepted", txHash: "FAIL" },
      async () => ({ success: false, message: { status: 1, result: "Out of chi.", chi_used: 500 } }),
      { submitted: true, admission: "accepted", finalized: true, executionFailed: true, txHash: "FAIL", message: "Out of chi." }
    ],
    [
      "an executed failure without a message",
      { submitted: true, admission: "accepted", txHash: "FAIL" },
      async () => ({ success: false }),
      { submitted: true, admission: "accepted", finalized: true, executionFailed: true, txHash: "FAIL", message: "Transaction failed" }
    ],
    [
      "an executed failure with an empty message",
      { submitted: true, admission: "accepted", txHash: "FAIL" },
      async () => ({ success: false, message: "" }),
      { submitted: true, admission: "accepted", finalized: true, executionFailed: true, txHash: "FAIL", message: "" }
    ],
    [
      "a finalized success",
      { submitted: true, admission: "accepted", txHash: "OK" },
      async () => ({ success: true }),
      { submitted: true, admission: "accepted", finalized: true, txHash: "OK", message: undefined }
    ],
    [
      "a receipt that does not arrive in time",
      { submitted: true, admission: "accepted", txHash: "SLOW" },
      async () => {
        throw new Error("timed out");
      },
      { submitted: true, admission: "accepted", finalized: false, txHash: "SLOW", message: undefined }
    ],
    [
      "an accepted submission without a hash",
      { submitted: true, admission: "accepted" },
      undefined,
      { submitted: true, admission: "accepted", finalized: false, txHash: undefined, message: undefined }
    ],
    [
      "a duplicate submission that has no confirmed receipt",
      { submitted: true, admission: "unknown", txHash: "DUP", message: "tx already exists in mempool" },
      async () => { throw new Error("timed out"); },
      { submitted: true, admission: "unknown", finalized: false, txHash: "DUP", message: "tx already exists in mempool" }
    ],
    [
      "a duplicate submission with a confirmed receipt",
      { submitted: true, admission: "unknown", txHash: "DUP", message: "tx already exists in mempool" },
      async () => ({ success: true }),
      { submitted: true, admission: "unknown", finalized: true, txHash: "DUP" }
    ],
    [
      "a mempool refusal without CheckTx evidence",
      { submitted: false, admission: "unknown", txHash: "POOL", message: "mempool is full" },
      undefined,
      { submitted: false, admission: "unknown", finalized: false, txHash: "POOL", message: "mempool is full" }
    ],
    [
      "an SDK-provided committed receipt alongside rejected admission",
      { submitted: false, admission: "rejected", finalized: true, receipt: { success: true, txHash: "DONE" } },
      undefined,
      { submitted: false, admission: "rejected", finalized: true, txHash: "DONE" }
    ]
  ])("reports %s", async (_case, submission, receipt, outcome) => {
    expect(await sendWith(submission, receipt)).toEqual(outcome);
  });

  it("falls back to on-chain SVG metadata when no logo URL is set", async () => {
    mockGetTokenMetadata.mockImplementation(async () => ({
      name: "Example",
      symbol: "EXP",
      logoUrl: null,
      logoSvg: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'></svg>"
    }));

    const client = new XianRpcClient("http://127.0.0.1:26657");
    await expect(client.getTokenMetadata("con_token")).resolves.toEqual({
      name: "Example",
      symbol: "EXP",
      logoUrl: null,
      logoSvg: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'></svg>"
    });
  });

  it("delegates state reads and read-only calls to xian-js", async () => {
    mockGetState.mockImplementation(async () => "123");
    mockCall.mockImplementation(async () => 30);

    const client = new XianRpcClient("http://127.0.0.1:26657");

    await expect(client.getState("con_pairs", "pairs", ["1", "token0"])).resolves.toBe("123");
    await expect(client.call({
      sender: "sender",
      contract: "con_dex",
      function: "getTradeFeeBps",
      kwargs: { account: "sender" }
    })).resolves.toBe(30);
    expect(mockGetState).toHaveBeenCalledWith("con_pairs", "pairs", ["1", "token0"]);
    expect(mockCall).toHaveBeenCalledWith({
      sender: "sender",
      contract: "con_dex",
      function: "getTradeFeeBps",
      kwargs: { account: "sender" }
    });
  });

  it("reads every page of the tokens an address holds", async () => {
    const token = (contract: string) => ({ contract, symbol: contract, name: null, balance: "1" });
    const page = Array.from({ length: 200 }, (_, index) => token(`con_${index}`));
    mockGetTokenBalances
      .mockImplementationOnce(async () => ({ items: page, total: 201 }))
      .mockImplementationOnce(async () => ({ items: [token("con_last")], total: 201 }));
    const client = new XianRpcClient("http://127.0.0.1:26657");
    const held = await client.getTokenBalances("addr");
    expect(held).toHaveLength(201);
    expect(held.at(-1)?.contract).toBe("con_last");
    expect(mockGetTokenBalances.mock.calls).toEqual([
      ["addr", { limit: 200, offset: 0 }],
      ["addr", { limit: 200, offset: 200 }]
    ]);
  });

  it("stops when a node promises more tokens than it sends", async () => {
    mockGetTokenBalances.mockImplementation(async () => ({ items: [], total: 5 }));
    await expect(new XianRpcClient("http://127.0.0.1:26657").getTokenBalances("addr")).resolves.toEqual([]);
  });

  it("says when a node keeps no transaction history, instead of showing none", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ result: { response: { code: 1, log: "Unknown query path: txs_by_sender", value: "AA==" } } }),
    })) as unknown as typeof fetch;

    const client = new XianRpcClient("http://127.0.0.1:26657");
    await expect(client.getTransactionHistory("addr")).rejects.toThrow("no transaction history");
  });

  it("keeps the canonical tx_hash from indexed transaction history", async () => {
    const indexedTx = {
      tx_hash: "TX-1",
      block_height: 12,
      sender: "addr",
      contract: "currency",
      function: "transfer",
      success: true
    };
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          result: {
            response: {
              code: 0,
              value: btoa(JSON.stringify([indexedTx]))
            }
          }
        })
    })) as unknown as typeof fetch;

    const client = new XianRpcClient("http://127.0.0.1:26657");
    await expect(client.getTransactionHistory("addr")).resolves.toEqual([indexedTx]);
  });

  it("does not take a malformed transaction history for an empty one", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => "not json",
    })) as unknown as typeof fetch;

    const client = new XianRpcClient("http://127.0.0.1:26657");
    await expect(client.getTransactionHistory("addr")).rejects.toThrow("no transaction history");
  });

  it("builds transaction-history queries from bracketed IPv6 loopback RPC URLs", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => "",
    })) as unknown as typeof fetch;

    const client = new XianRpcClient("http://[::1]:26657");
    await expect(client.getTransactionHistory("addr")).rejects.toThrow("no transaction history");
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/^http:\/\/\[::1\]:26657\/abci_query\?path=/),
      { method: "POST" }
    );
  });
});
