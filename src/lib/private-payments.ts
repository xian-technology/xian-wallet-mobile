import { discoverMatRiCTPool, loadMatRiCTHistory, loadPrivatePaymentFeeCap } from "@xian-tech/client/matrict";
import {
  PrivateWalletProduct,
  privateHistoryOptions,
  privatePaymentReceipt,
  readPublicXian,
  recoverPrivatePayment,
  type PrivateWalletPlatform,
} from "@xian-tech/client/matrict-product";
import {
  loadUnlockedWalletMaterial,
  privateSessionGeneration,
} from "./wallet-controller";
import { activityNetworkKey, makeLocalActivityTx, saveLocalActivityTx } from "./local-activity";
import { updateWalletState, type StoredWalletState } from "./storage";
import { rpcClientForState } from "./network-client";

async function unlocked() {
  const wallet = await loadUnlockedWalletMaterial();
  if (!wallet) throw Error("Wallet is locked");
  return wallet;
}
function privateProfile({ privateProfiles }: Pick<StoredWalletState, "privateProfiles">, network: string) {
  return privateProfiles?.find((p) => p.network === network) ?? null;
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
    read: async (network) => privateProfile((await unlocked()).state, network),
    save: async (network, prev, next) => {
      const { state } = await unlocked();
      // Others write too, such as the balances. Only what the profile belongs to must be as it was.
      const place = (wallet: typeof state, profile = privateProfile(wallet, network)) =>
        JSON.stringify([wallet.walletEncryption, wallet.publicKey, wallet.rpcUrl, wallet.activeNetworkId, profile]);
      const saved = await updateWalletState((current) => {
        assertActive();
        if (current.activeNetworkId !== network || place(current) !== place(state, prev))
          throw Error("Private wallet changed before saving");
        return {
          ...current,
          privateProfiles: [
            ...(current.privateProfiles ?? []).filter((p) => p.network !== network),
            next,
          ],
          privateRevision: (current.privateRevision ?? 0) + 1,
        };
      });
      if (!saved) throw Error("Private wallet changed before saving");
    },
    history: async (pin) => {
      const history = await loadMatRiCTHistory(privateHistoryOptions(pin));
      return { height: String(history.height), history };
    },
    discover: (rpcUrl) => discoverMatRiCTPool({ rpcUrl }),
    chiRate: async () => {
      const rate = await rpcClientForState((await unlocked()).state).getChiRate();
      return rate == null ? null : Number(rate);
    },
    funds: async (sender) => {
      const client = rpcClientForState((await unlocked()).state);
      return readPublicXian((...key) => client.getState(...key), sender);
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
  return {
    activate() {
      active = true;
    },
    dispose() {
      active = false;
      ++screenGeneration;
    },
    run: product.run.bind(product),
  };
}
