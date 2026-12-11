import { fixedValueText } from "@xian-tech/client";
import { loadMatRiCTHistory, loadPrivatePaymentFeeCap } from "@xian-tech/client/matrict";
import {
  PrivateWalletProduct,
  privateHistoryOptions,
  parsePrivateXianAmount,
  privatePaymentReceipt,
  recoverPrivatePayment,
  type PrivateWalletPlatform,
} from "@xian-tech/client/matrict-product";
import {
  loadUnlockedWalletMaterial,
  privateSessionGeneration,
} from "./wallet-controller";
import { activityNetworkKey, makeLocalActivityTx, saveLocalActivityTx } from "./local-activity";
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
  let active = true,
    screenGeneration = 0;
  function assertActive() {
    if (!active)
      throw Error(
        "Private wallet screen changed. Review the transaction again.",
      );
  }
  const platform: PrivateWalletPlatform = {
    execute,
    identity: async () => {
      assertActive();
      const { state } = await unlocked(),
        preset = state.networkPresets.find(
          (p) => p.id === state.activeNetworkId,
        );
      assertActive();
      return {
        network: state.activeNetworkId,
        rpcUrl: state.rpcUrl,
        expectedChain: preset?.chainId,
        sender: state.publicKey,
        lease: JSON.stringify([
          privateSessionGeneration(),
          screenGeneration,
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
      assertActive();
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
    feeCap: (pin) => loadPrivatePaymentFeeCap(privateHistoryOptions(pin)),
    estimateChi: async (sender, call, pin, guard, maxTxChi) => {
      const { state } = await unlocked();
      if (
        new URL(state.rpcUrl).href !== pin.rpc_url ||
        state.publicKey !== sender
      )
        throw Error("The fee payer or validating node changed.");
      await guard();
      return rpcClientForState(state).estimatePrivateAllowance(sender, call, maxTxChi);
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
        beforeSign: guard,
        mode: "checktx",
        waitForTx: true,
        onPreparedTransaction: async (p) => {
          await guard();
          await persist(p);
          const activity = makeLocalActivityTx({
            ...call,
            kwargs: call.contract === "currency" && call.function === "approve"
              ? { to: call.kwargs.to, amount: call.kwargs.amount }
              : {},
            sender: state.publicKey,
            txHash: p.txHash,
            admission: "unknown",
            finalized: false,
          });
          if (activity) {
            await saveLocalActivityTx(activityNetworkKey(state), activity).catch(() => undefined);
          }
          await guard();
        },
      });
      return privatePaymentReceipt(result);
    },
  };
  const product = new PrivateWalletProduct(platform);
  async function allowanceContext() {
    assertActive();
    const { state } = await unlocked();
    const pin = state.privateProfiles?.find(
      (p) => p.network === state.activeNetworkId,
    )?.pin;
    const chain = state.networkPresets.find(
      (p) => p.id === state.activeNetworkId,
    )?.chainId;
    if (
      !pin ||
      new URL(state.rpcUrl).href !== pin.rpc_url ||
      (chain && chain !== pin.chain_id)
    )
      throw Error("Verify the current private network profile.");
    return {
      state,
      pin,
      lease: JSON.stringify([
        privateSessionGeneration(),
        state.privateRevision,
        state.activeNetworkId,
        state.publicKey,
        pin,
      ]),
    };
  }
  return {
    activate() {
      active = true;
    },
    dispose() {
      active = false;
      ++screenGeneration;
    },
    run: product.run.bind(product),
    async depositAllowance() {
      const { state, pin, lease } = await allowanceContext();
      await platform.history(pin);
      const value = await rpcClientForState(state).getState(
        "currency",
        "approvals",
        [state.publicKey, "con_native_shielded_pool"],
      );
      if (lease !== (await allowanceContext()).lease)
        throw Error("Wallet changed while checking the public allowance.");
      const decimal =
        value == null
          ? "0"
          : (fixedValueText(value) ??
            (typeof value === "string" ||
            typeof value === "bigint" ||
            Number.isSafeInteger(value)
              ? String(value)
              : ""));
      return parsePrivateXianAmount(decimal, 8, true);
    },
  };
}
