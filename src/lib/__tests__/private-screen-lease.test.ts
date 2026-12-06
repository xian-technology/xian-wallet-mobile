import { createPrivatePayments } from "../private-payments";
import type { PrivateWalletPlatform } from "@xian-tech/client/matrict-product";

let mockPlatform: PrivateWalletPlatform;
const mockSend = jest.fn();
jest.mock("@xian-tech/client/matrict-product", () => {
  const actual = jest.requireActual("@xian-tech/client/matrict-product");
  return { ...actual, PrivateWalletProduct: class extends actual.PrivateWalletProduct {
    constructor(platform: PrivateWalletPlatform) { super(platform); mockPlatform = platform; }
  } };
});
jest.mock("../wallet-controller", () => ({
  privateSessionGeneration: () => 1,
  loadUnlockedWalletMaterial: async () => ({ privateKey: "test", state: {
    publicKey: "payer", activeNetworkId: "local", rpcUrl: "http://localhost", networkPresets: [{ id: "local", chainId: "chain" }],
    privateProfiles: [{ network: "local", pin: { chain_id: "chain" } }], walletEncryption: { version: 1 },
  } }),
}));
jest.mock("../storage", () => ({ replaceWalletStateIfUnchanged: jest.fn() }));
jest.mock("../network-client", () => ({ rpcClientForState: () => ({ sendCall: mockSend }) }));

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
