import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { createHash } from "node:crypto";
import { decodeSubmittedTransaction, type XianSignedTransaction } from "@xian-tech/client";
import { XianRpcClient } from "../rpc-client";
import { rpcClientForState } from "../network-client";

jest.mock("../wallet-controller", () => {
  const { Ed25519Signer } = jest.requireActual<typeof import("@xian-tech/client")>("@xian-tech/client");
  return {
    loadUnlockedWalletMaterial: async () => {
      const privateKey = "11".repeat(32);
      return { privateKey, state: { publicKey: new Ed25519Signer(privateKey).address } };
    },
    signWalletTransaction: (client: import("@xian-tech/client").XianClient, key: string,
                            tx: import("@xian-tech/client").XianUnsignedTransaction) =>
      client.signTx(tx, new Ed25519Signer(key))
  };
});

describe("mobile automatic nonce ownership", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it.each([false, true])("submits simultaneous wallet sends with distinct nonces (shared wrappers: %s)", async (shared) => {
    let nextNonce = 7;
    const nonces: number[] = [];
    const json = (value: unknown) => new Response(JSON.stringify(value), {
      status: 200, headers: { "content-type": "application/json" }
    });
    global.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/status") return json({ result: { node_info: { network: "nonce-test" } } });
      if (url.pathname === "/abci_query") {
        return json({ result: { response: { code: 0, value: btoa(String(nextNonce)) } } });
      }
      if (url.pathname === "/" && init?.method === "POST" && typeof init.body === "string") {
        const request = JSON.parse(init.body) as { method: string; params: { tx: string } };
        expect(request.method).toBe("broadcast_tx_sync");
        const bytes = Buffer.from(request.params.tx, "base64");
        const transaction = decodeSubmittedTransaction(bytes, "xian_vm_v2") as XianSignedTransaction;
        const nonce = Number(transaction.payload.nonce);
        nonces.push(nonce);
        const code = nonce === nextNonce ? 0 : 1;
        if (code === 0) nextNonce++;
        const hash = createHash("sha256").update(bytes).digest("hex").toUpperCase();
        return json({ result: { code, hash, log: "bad nonce" } });
      }
      expect(url.pathname).toBe("/tx");
      return json({ result: { hash: url.searchParams.get("hash")?.slice(2), height: "1", tx_result: { code: 0 } } });
    }) as unknown as typeof fetch;
    const network = { rpcUrl: "http://127.0.0.1:27657", networkPresets: [] };
    const first = shared ? rpcClientForState(network) : new XianRpcClient("http://127.0.0.1:26657");
    const second = shared ? rpcClientForState({ ...network }) : first;
    const send = (client: XianRpcClient) => client.sendTransaction({
      privateKey: "11".repeat(32), contract: "currency", function: "transfer",
      kwargs: { to: "ab".repeat(32), amount: 1 }, chi: 500
    });
    const results = await Promise.all([send(first), send(second)]);
    expect(results.map((result) => result.admission)).toEqual(["accepted", "accepted"]);
    expect(results.map((result) => result.finalized)).toEqual([true, true]);
    expect(nonces).toEqual([7, 8]);
  });

  it("keeps an old review's RPC endpoint when the selected network changes", async () => {
    global.fetch = jest.fn(async (input: unknown) => new Response(JSON.stringify({
      result: { node_info: { network: new URL(String(input)).port } }
    }), { status: 200 })) as unknown as typeof fetch;
    const first = rpcClientForState({ rpcUrl: "http://127.0.0.1:28657", networkPresets: [] });
    const selected = rpcClientForState({ rpcUrl: "http://127.0.0.1:29657", networkPresets: [] });
    await expect(selected.getChainId()).resolves.toBe("29657");
    await expect(first.getChainId()).resolves.toBe("28657");
  });
});
