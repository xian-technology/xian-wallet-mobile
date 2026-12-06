import { XianRpcClient } from "../rpc-client";

const mockLoadState = jest.fn();
const mockSign = jest.fn();
jest.mock("../wallet-controller", () => ({
  loadUnlockedWalletMaterial: async () => {
    const state = await mockLoadState();
    return state ? { state } : null;
  },
  privateSessionGeneration: () => 1,
  signWalletTransaction: (...args: unknown[]) => mockSign(...args),
}));

const pin = {
  version: 1, trust: "validating-node", rpc_url: "http://localhost/", chain_id: "chain",
  first_block_hash: "1".repeat(64), pool_id: "2".repeat(64),
};
const sender = "a".repeat(64);
const network = {
  activeNetworkId: "local", publicKey: sender, rpcUrl: pin.rpc_url,
  networkPresets: [{ id: "local", chainId: pin.chain_id }],
  privateProfiles: [{ network: "local", pin }],
};
const record = { contract: "con_native_shielded_pool", function: "withdraw", kwargs: { record: "local proof" } };
const allowance = { contract: "currency", function: "approve", kwargs: { to: record.contract, amount: { __fixed__: "1" } } };
let rpc: XianRpcClient;
const unsigned = (chi: number | bigint) => ({
  payload: { ...record, sender, chi_supplied: chi, chain_id: pin.chain_id, nonce: 1 },
});
const originalFetch = global.fetch;
const routes: string[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  routes.length = 0;
  mockLoadState.mockResolvedValue(network);
  global.fetch = jest.fn(async (url, init) => {
    const request = init?.body ? JSON.parse(String(init.body)) : undefined;
    const path = request?.params?.path ?? new URL(String(url)).searchParams.get("path")?.replaceAll('"', "") ?? "";
    routes.push(request?.method === "block" ? "/block" : path);
    const abci = (value: unknown) => ({
      response: { code: 0, height: "12", info: "dict", key: btoa("__fee_policy"), value: btoa(JSON.stringify(value)) },
    });
    let result: unknown;
    if (request?.method === "block") {
      result = { block_id: { hash: pin.first_block_hash }, block: { header: { height: "1", chain_id: pin.chain_id } } };
    } else if (path === "/matrict/status") {
      result = abci({ enabled: true, suite: "xian-matrict-n50-v1", chain_id: pin.chain_id,
        pool_id: pin.pool_id, height: 12, app_hash: "3".repeat(64), note_count: 0, serial_count: 0 });
    } else if (path === "/get/__fee_policy") {
      result = abci({ tx_fee_mode: "paid_metered", max_tx_chi: 410, max_block_chi: 4_100 });
    } else if (path.startsWith("/simulate_tx/")) {
      result = abci({ status: 0, chi_used: 409 });
    } else throw Error("Unexpected route: " + path);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
  }) as typeof fetch;
  rpc = new XianRpcClient(pin.rpc_url, { expectedChainId: pin.chain_id });
});
afterEach(() => { global.fetch = originalFetch; });

it("applies the pinned chain limit to generic signatures for records and public allowances", async () => {
  await expect(rpc.signTransaction("test", unsigned(411))).rejects.toThrow("410");
  await expect(rpc.signTransaction("test", { payload: { ...unsigned(411).payload, ...allowance } })).rejects.toThrow("410");
  expect(mockSign).not.toHaveBeenCalled();
  const tx = unsigned(410n);
  await rpc.signTransaction("test", tx);
  expect(mockSign).toHaveBeenCalledTimes(1);
  expect(routes.filter(path => path === "/get/__fee_policy")).toHaveLength(3);
});

it("requires a configured profile and refuses to sign when the selected profile changes during the lookup", async () => {
  mockLoadState.mockResolvedValueOnce({ ...network, privateProfiles: [] });
  await expect(rpc.signTransaction("test", unsigned(410))).rejects.toThrow(/profile|disabled/i);
  expect(routes).toEqual([]);
  mockLoadState.mockResolvedValueOnce(network).mockResolvedValue({ ...network, rpcUrl: "https://different.example" });
  await expect(rpc.signTransaction("test", unsigned(410))).rejects.toThrow(/changed|profile/i);
  expect(mockSign).not.toHaveBeenCalled();
});

it.each([
  null,
  { ...network, publicKey: "b".repeat(64) },
  { ...network, networkPresets: [{ id: "local", chainId: "another-chain" }] },
])("requires an unlocked account on the selected chain", async state => {
  mockLoadState.mockResolvedValue(state);
  await expect(rpc.signTransaction("test", unsigned(410))).rejects.toThrow(/unlock|changed/i);
  expect(routes).toEqual([]);
  expect(mockSign).not.toHaveBeenCalled();
});

it("rejects a replaced pool pin even on the same chain and endpoint", async () => {
  mockLoadState.mockResolvedValueOnce(network).mockResolvedValue({
    ...network, privateProfiles: [{ network: "local", pin: { ...pin, pool_id: "4".repeat(64) } }],
  });
  await expect(rpc.signTransaction("test", unsigned(410))).rejects.toThrow(/changed/i);
  expect(mockSign).not.toHaveBeenCalled();
});

it("discards a signature if its profile changes while the signer is active", async () => {
  mockSign.mockImplementationOnce(async () => {
    mockLoadState.mockResolvedValue({ ...network, privateProfiles: [] });
    return { signed: true };
  });
  await expect(rpc.signTransaction("test", unsigned(410))).rejects.toThrow(/profile/i);
});

it("rechecks the initiating screen after fetching the limit and before signing", async () => {
  const screenGuard = async () => {
    expect(routes).toContain("/get/__fee_policy");
    throw Error("Screen closed");
  };
  await expect(rpc.signTransaction("test", unsigned(410), screenGuard)).rejects.toThrow("Screen closed");
  expect(mockSign).not.toHaveBeenCalled();
});

it("clamps the generic allowance estimate at the configured cap and keeps native records out of simulation", async () => {
  await expect(rpc.estimateChi({ sender, ...record })).rejects.toThrow(/local|manual|explicit/i);
  expect(routes).toEqual([]);
  await expect(rpc.estimateChi({ sender, ...allowance })).resolves.toEqual({ estimated: 409, supply: 410 });
  expect(routes.filter(path => path.startsWith("/simulate_tx/"))).toHaveLength(1);
  expect(routes).toContain("/get/__fee_policy");
});

it("keeps implicit private budgets out of generic preparation and submission", async () => {
  await expect(rpc.buildTransaction({ sender, ...allowance })).rejects.toThrow(/review.*fee budget/i);
  await expect(rpc.sendCall({ privateKey: "test", ...record })).rejects.toThrow(/review.*fee budget/i);
  expect(routes).toEqual([]);
});
