import { nameCalls, nameStanding, ownedPicture, xianName, type NameCall, type NameOffer, type NameStanding, type NftPicture } from "@xian-tech/client";
import { fixedUnits } from "@xian-tech/dex";
import { errorTap, successTap } from "../../lib/haptics";
import { nativeSpendShortfall } from "../../lib/native-fee";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../../lib/rpc-client";
import { rememberName } from "../../lib/storage";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded
} from "../../lib/transaction-notifications";
import type { useTransactionReview } from "../../lib/transaction-review";
import type { useNames } from "../../lib/use-names";
import type { useTask } from "../../lib/use-task";
import type { WalletContextValue } from "../../lib/wallet-context";
import { callOf, CHANGE_TEXT, isApproved, isPaid, type NameChange, type NamesStep } from "./changes";

/** What the actions of the names screen work with. */
export interface NamesFlow {
  wallet: Pick<WalletContextValue, "rpc" | "refreshBalances" | "showToast" | "notifyActivityChanged">;
  dashboardUrl: string | undefined;
  account: string;
  /** In XIAN; not known before the first answer. */
  balance: string | null | undefined;
  names: ReturnType<typeof useNames>;
  review: ReturnType<typeof useTransactionReview>;
  run: ReturnType<typeof useTask>["run"];
  /** Where the user is now: an answer that arrives after they went elsewhere is dropped. */
  at: { readonly current: NamesStep };
  go: (step: NamesStep) => void;
  /** Covers the screen while a transaction is on its way. */
  setSending: (label: string | null) => void;
}

const STANDING_TEXT: Record<Exclude<NameStanding, "free" | "own">, string> = {
  taken: "This name belongs to somebody else.",
  contract: "This is the name of a contract. It cannot be registered.",
  invalid: "A name has 3 to 32 characters: a to z and digits."
};

const APPROVAL_LABELS = { sent: "Approval sent.", finalized: "Approval complete.", accepted: "Approval accepted.", failed: "Approval failed." };

/** Opens a name of the account, or offers a free one. */
export function lookUp(flow: NamesFlow, text: string) {
  const { wallet, account, names, at, go } = flow;
  return flow.run(async () => {
    const from = at.current;
    const standing = await nameStanding(wallet.rpc.nameClient(), text, account);
    if (at.current !== from) return;
    const name = xianName(text) ?? "";
    if (standing === "own") {
      await rememberName(names.key, name);
      if (await names.reload() && at.current === from) go({ at: "name", name });
    } else if (standing !== "free") {
      wallet.showToast(STANDING_TEXT[standing], "warning");
    } else if (names.offer?.open) {
      go({ at: "offer", change: { kind: "register", name } });
    } else {
      wallet.showToast("This name is free, but this network does not register new names at the moment.", "warning");
    }
  });
}

/** Estimates the change and shows it with its fee. */
export function openReview(flow: NamesFlow, change: NameChange, offer = flow.names.offer) {
  const { wallet: { rpc }, account, balance, review, at, go } = flow;
  return flow.run(async () => {
    const from = at.current;
    const context = review.capture();
    const [estimate, chiRate] = await Promise.all([rpc.estimateChi({ sender: account, ...callOf(change) }), rpc.getChiRate()]);
    if (at.current !== from) return;
    const amount = isPaid(change) && offer ? offer.price : "0";
    const shortfall = nativeSpendShortfall({ balance, amount, chi: estimate.supply, chiRate });
    if (shortfall) throw new Error(`Your balance does not cover this and the network fee of ${shortfall.fee} XIAN.`);
    if (review.confirm(context)) go({ at: "review", change, from, estimate, chiRate });
  });
}

/** Lets the registry take exactly the price that is shown, then goes on to the review. */
export async function approve(flow: NamesFlow, change: NameChange, { price }: NameOffer): Promise<void> {
  const { balance, names, review, at, setSending } = flow;
  if (balance != null && fixedUnits(balance) < fixedUnits(price)) {
    flow.wallet.showToast(`The name costs ${price} XIAN. This account has ${balance} XIAN.`, "danger");
    return;
  }
  const from = at.current;
  review.confirm(review.capture());
  setSending(`Approving ${price} XIAN…`);
  await send(flow, nameCalls.approve(price), APPROVAL_LABELS);
  const next = await names.reload();
  if (at.current !== from) return;
  // The price may have risen meanwhile: then the offer shows the new one.
  if (next?.offer && isApproved(next.offer)) await openReview(flow, change, next.offer);
  setSending(null);
}

export async function sendChange(flow: NamesFlow, { change, estimate }: Extract<NamesStep, { at: "review" }>): Promise<SendOutcome> {
  const { names, at, go, setSending } = flow;
  const from = at.current;
  const text = CHANGE_TEXT[change.kind];
  setSending(`${text.sending} ${change.name}…`);
  // First, since the app may be closed before the answer.
  if (change.kind === "register") await rememberName(names.key, change.name);
  const result = await send(flow, callOf(change), { finalized: text.done, accepted: text.done, failed: text.failed }, estimate);
  const next = transactionSucceeded(result) ? await stepAfter(names, change.name) : from;
  if (at.current === from) {
    go(next);
    setSending(null);
  }
  return result;
}

/** The changed name, or the list when the node does not show it yet. */
async function stepAfter(names: NamesFlow["names"], name: string): Promise<NamesStep> {
  const found = await names.reload();
  return found?.owned.names.some((owned) => owned.name === name) ? { at: "name", name } : { at: "list" };
}

export async function lookUpPicture(flow: NamesFlow, name: string, text: string): Promise<void> {
  const { wallet, account, at } = flow;
  const from = at.current;
  let picture: NftPicture | null = null;
  await flow.run(async () => {
    picture = await ownedPicture(wallet.rpc.nameClient(), account, text);
    if (!picture) wallet.showToast("This account has no such NFT with a picture on the chain.", "warning");
  });
  if (picture && at.current === from) await openReview(flow, { kind: "picture", name, picture });
}

/** Sends a call and says in toasts how it went. */
async function send(flow: NamesFlow, call: NameCall, labels: Partial<typeof APPROVAL_LABELS>, estimate?: ChiEstimate): Promise<SendOutcome> {
  const { wallet: { showToast, refreshBalances }, dashboardUrl } = flow;
  const result = await attempt(flow, call, estimate);
  const sentShown = showTransactionSentToast(showToast, dashboardUrl, result, labels);
  scheduleTransactionStatusToast(showToast, dashboardUrl, result, sentShown ? 1600 : 0, labels);
  if (transactionSucceeded(result)) successTap();
  else if (transactionFailed(result)) errorTap();
  void refreshBalances();
  return result;
}

/** A failure before the transaction left the device is an outcome too. */
async function attempt({ wallet: { rpc, notifyActivityChanged }, review }: NamesFlow, call: NameCall, estimate?: ChiEstimate): Promise<SendOutcome> {
  try {
    const material = await review.loadMaterial();
    const sender = material.state.publicKey;
    const chi = chiToSupply(estimate ?? await rpc.estimateChi({ sender, ...call }));
    const result = await rpc.sendTransaction({ privateKey: material.privateKey, ...call, chi });
    if (result.txHash && (result.finalized || !transactionFailed(result))) notifyActivityChanged({ ...result, ...call, sender });
    return result;
  } catch (error) {
    return { submitted: false, admission: "unknown", finalized: false, message: error instanceof Error ? error.message : "Not sent." };
  }
}
