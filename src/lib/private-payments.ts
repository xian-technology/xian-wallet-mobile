import { loadMatRiCTHistory } from "@xian-tech/client/matrict";
import {
  PrivateWalletProduct,
  privateHistoryOptions,
  privatePaymentReceipt,
  recoverPrivatePayment,
  type PrivateWalletPlatform,
} from "@xian-tech/client/matrict-product";
import {
  loadUnlockedWalletMaterial,
  privateSessionGeneration,
} from "./wallet-controller";
import { replaceWalletStateIfUnchanged } from "./storage";
import { rpcClientForState } from "./network-client";

async function unlocked() {
  const wallet = await loadUnlockedWalletMaterial();
  if (!wallet) throw Error("Wallet is locked");
  return wallet;
}
/** The WebView supplies only the local crypto operation. Signing stays inside the wallet controller. */
export function createPrivatePayments(
  execute: PrivateWalletPlatform["execute"],
) {
  return new PrivateWalletProduct({
    execute,
    identity: async () => {
      const { state } = await unlocked(),
        preset = state.networkPresets.find(
          (p) => p.id === state.activeNetworkId,
        );
      return {
        network: state.activeNetworkId,
        rpcUrl: state.rpcUrl,
        expectedChain: preset?.chainId,
        sender: state.publicKey,
        lease: JSON.stringify([
          privateSessionGeneration(),
          state.walletEncryption,
        ]),
      };
    },
    read: async (network) =>
      (await unlocked()).state.privateProfiles?.find(
        (p) => p.network === network,
      ) ?? null,
    save: async (network, prev, next) => {
      const { state } = await unlocked();
      const profiles = state.privateProfiles ?? [];
      if (
        state.activeNetworkId !== network ||
        JSON.stringify(profiles.find((p) => p.network === network) ?? null) !==
          JSON.stringify(prev)
      )
        throw Error("Private wallet changed before saving");
      const newState = {
        ...state,
        privateProfiles: [
          ...profiles.filter((p) => p.network !== network),
          next,
        ],
        privateRevision: (state.privateRevision ?? 0) + 1,
      };
      if (
        !(await replaceWalletStateIfUnchanged(JSON.stringify(state), newState))
      )
        throw Error("Wallet changed before saving");
    },
    history: async (pin) => {
      const history = await loadMatRiCTHistory(privateHistoryOptions(pin));
      return { height: String(history.height), history };
    },
    recover: async (pending, pin, sender, guard) => {
      const client = rpcClientForState((await unlocked()).state);
      return recoverPrivatePayment(
        pending,
        pin,
        sender,
        guard,
        (hash) => client.getPrivateReceipt(hash),
        (tx) =>
          client.broadcastSignedTransaction(tx, {
            mode: "checktx",
            waitForTx: true,
          }),
      );
    },
    send: async (call, chi, guard, persist) => {
      await guard();
      const { state, privateKey } = await unlocked();
      const pin = state.privateProfiles?.find(
        (p) => p.network === state.activeNetworkId,
      )?.pin;
      if (!pin) throw Error("Private pool is disabled");
      const result = await rpcClientForState(state).sendCall({
        ...call,
        privateKey,
        chainId: pin.chain_id,
        chiSupplied: chi,
        mode: "checktx",
        waitForTx: true,
        onPreparedTransaction: async (p) => {
          await guard();
          await persist(p);
        },
      });
      return privatePaymentReceipt(result);
    },
  });
}
