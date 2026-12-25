import { createPrivatePayments } from "../private-payments";
import { privateHistoryOptions, type PrivateNodePin, type PrivateWalletPlatform } from "@xian-tech/client/matrict-product";
import { saveLocalActivityTx } from "../local-activity";

let mockPlatform: PrivateWalletPlatform;
const mockSend = jest.fn();
const mockFeeCap = jest.fn();
const mockEstimate = jest.fn();
const mockChiRate = jest.fn();
const mockGetState = jest.fn();
const mockPin: PrivateNodePin = {
  version: 1, trust: "validating-node", rpc_url: "http://localhost/", chain_id: "chain",
  first_block_hash: "1".repeat(64), pool_id: "2".repeat(64),
};
jest.mock("@xian-tech/client/matrict", () => ({
  ...jest.requireActual("@xian-tech/client/matrict"),
  loadPrivatePaymentFeeCap: (...args: unknown[]) => mockFeeCap(...args),
  loadMatRiCTHistory: async () => ({ height: 12 }),
}));
jest.mock("@xian-tech/client/matrict-product", () => {
  const actual = jest.requireActual("@xian-tech/client/matrict-product");
  return { ...actual, PrivateWalletProduct: class extends actual.PrivateWalletProduct {
    constructor(platform: PrivateWalletPlatform) { super(platform); mockPlatform = platform; }
  } };
});
const wallet = {
  publicKey: "a".repeat(64), activeNetworkId: "local", rpcUrl: "http://localhost", networkPresets: [{ id: "local", chainId: "chain" }],
  privateProfiles: [{ network: "local", pin: mockPin, backup: "{}" }], walletEncryption: { version: 1 },
};
let mockStored: Record<string, unknown> = wallet;
/** What another part of the wallet writes while the private wallet saves. */
let mockMeanwhile: Record<string, unknown> = {};
jest.mock("../wallet-controller", () => ({
  privateSessionGeneration: () => 1,
  loadUnlockedWalletMaterial: async () => {
    const state = mockStored;
    mockStored = { ...mockStored, ...mockMeanwhile };
    return { privateKey: "test", state };
  },
}));
jest.mock("../storage", () => ({
  updateWalletState: async (update: (state: object) => typeof mockStored) => (mockStored = update(mockStored)),
}));
beforeEach(() => { mockStored = wallet; mockMeanwhile = {}; });
jest.mock("../network-client", () => ({ rpcClientForState: () => ({ sendCall: mockSend, estimatePrivateAllowance: mockEstimate, getChiRate: mockChiRate, getState: mockGetState }) }));
jest.mock("../local-activity", () => ({
  ...jest.requireActual("../local-activity"),
  saveLocalActivityTx: jest.fn(async () => undefined),
}));

it("rejects a withdrawal over the selected network's maximum before proving or signing", async () => {
  const prove = jest.fn();
  mockFeeCap.mockResolvedValue(4_000);
  const product = createPrivatePayments(prove);
  await expect(product.run({
    action: "prepare", password: "example",
    intent: { op: "withdraw", amount: "10", recipient: "b".repeat(64), chi: 44_000 },
  })).rejects.toThrow(/4000/);
  expect(mockFeeCap).toHaveBeenCalledWith(privateHistoryOptions(mockPin));
  expect(prove).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

it("estimates the public allowance using the pinned network's budget", async () => {
  mockFeeCap.mockResolvedValue(410);
  mockEstimate.mockResolvedValue(409);
  const product = createPrivatePayments(jest.fn());
  const { review } = await product.run({
    action: "prepare", password: "example",
    intent: { op: "allowance", amount: "10", recipient: "", chi: "estimate" },
  });
  expect(mockEstimate).toHaveBeenCalledWith("a".repeat(64), {
    contract: "currency", function: "approve",
    kwargs: { to: "con_native_shielded_pool", amount: { __fixed__: "0.0000001" } },
  }, 410);
  expect(review?.chi).toBe(409);
});

it("reads the price of chi and the public XIAN from the selected node", async () => {
  createPrivatePayments(jest.fn());
  mockChiRate.mockResolvedValueOnce(500n).mockResolvedValueOnce(null);
  expect(await mockPlatform.chiRate!()).toBe(500);
  expect(await mockPlatform.chiRate!()).toBeNull();
  mockGetState.mockImplementation(async (_contract, variable) => (variable === "balances" ? { __fixed__: "1.5" } : null));
  expect(await mockPlatform.funds!("payer")).toEqual({ balance: "150000000", allowance: "0" });
  expect(mockGetState.mock.calls).toEqual([
    ["currency", "balances", ["payer"]],
    ["currency", "approvals", ["payer", "con_native_shielded_pool"]],
  ]);
});

it("invalidates old reviews before local signing when an account or screen leaves and returns", async () => {
  const product = createPrivatePayments(async () => { throw Error("not used"); });
  const initial = JSON.stringify(await mockPlatform.identity());
  const guard = async () => { if (JSON.stringify(await mockPlatform.identity()) !== initial) throw Error("stale context"); };
  const signed = jest.fn(), persisted = jest.fn();
  mockSend.mockImplementation(async ({ beforeSign }) => {
    product.dispose(); product.activate(); await beforeSign(); signed();
  });
  await expect(mockPlatform.send({ contract: "currency", function: "approve", kwargs: {} }, 450, guard, persisted)).rejects.toThrow("stale context");
  expect(signed).not.toHaveBeenCalled(); expect(persisted).not.toHaveBeenCalled();
  product.dispose(); await expect(mockPlatform.identity()).rejects.toThrow("screen changed");
});

it("keeps a private approval in Activity when its receipt wait expires", async () => {
  createPrivatePayments(jest.fn());
  const hash = "B".repeat(64);
  const persist = jest.fn(async () => undefined);
  mockSend.mockImplementationOnce(async ({ onPreparedTransaction }) => {
    await onPreparedTransaction({ txHash: hash });
    expect(persist).toHaveBeenCalledWith({ txHash: hash });
    expect(saveLocalActivityTx).toHaveBeenCalledWith(
      `local|http://localhost|${"a".repeat(64)}`,
      expect.objectContaining({
        tx_hash: hash, contract: "con_native_shielded_pool", function: "pay",
        local_status: "pending", payload: expect.objectContaining({ kwargs: {} }),
      }),
    );
    throw Error("receipt lookup timed out");
  });

  await expect(mockPlatform.send({
    contract: "con_native_shielded_pool", function: "pay", kwargs: { amount: "5" },
  }, 450, async () => undefined, persist)).rejects.toThrow("receipt lookup timed out");
});

describe("saving private money", () => {
  const next = { network: "local", pin: mockPin, backup: '{"spent":1}' };
  const save = () => mockPlatform.save("local", wallet.privateProfiles[0]!, next);
  beforeEach(() => { createPrivatePayments(jest.fn()); });

  it("is not lost when the balances are written at the same time", async () => {
    mockMeanwhile = { assetNetworkStates: { local: { currency: { status: "available" } } } };
    await save();
    expect(mockStored).toEqual({ ...wallet, ...mockMeanwhile, privateProfiles: [next], privateRevision: 1 });
  });

  it("starts with a wallet that has none", async () => {
    const { privateProfiles: _none, ...fresh } = wallet;
    mockStored = fresh;
    expect(await mockPlatform.read("local")).toBeNull();
    await mockPlatform.save("local", null, next);
    expect(mockStored).toEqual({ ...fresh, privateProfiles: [next], privateRevision: 1 });
  });

  it.each([
    ["the profile", { privateProfiles: [{ ...next, backup: "newer" }] }],
    ["the network", { activeNetworkId: "other" }],
    ["the account", { publicKey: "b".repeat(64) }],
    ["the wallet", { walletEncryption: { version: 2 } }],
  ])("is refused when %s changed meanwhile", async (_what, change) => {
    mockMeanwhile = change;
    await expect(save()).rejects.toThrow("changed before saving");
    expect(mockStored).toEqual({ ...wallet, ...change });
  });
});
