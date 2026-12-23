import React, { useEffect, useRef, useState } from "react";
import { RefreshControl } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { ownedPictures, type NftPicture } from "@xian-tech/client";
import { Button } from "../../components/Button";
import { ReviewActions } from "../../components/ReviewActions";
import { Screen, Working } from "../../components/Screen";
import { NATIVE_TOKEN_CONTRACT } from "../../lib/native-fee";
import { useTransactionReview } from "../../lib/transaction-review";
import { useNames } from "../../lib/use-names";
import { useTask } from "../../lib/use-task";
import { useWallet } from "../../lib/wallet-context";
import type { RootStackScreenProps } from "../../navigation/types";
import { useColors } from "../../theme";
import { approve, lookUp, lookUpPicture, openReview, sendChange, type NamesFlow } from "./actions";
import { CHANGE_TEXT, isApproved, stepBefore, titleOf, type NamesStep } from "./changes";
import { NameList, NamePage, OfferPage, PicturesPage, ReviewPage } from "./views";

type At<Place extends NamesStep["at"]> = Extract<NamesStep, { at: Place }>;
interface StepProps<Place extends NamesStep["at"]> {
  flow: NamesFlow;
  step: At<Place>;
  busy: boolean;
}

/** The names of the account in use: getting one, renewing it, and what it shows. */
export function NamesScreen({ navigation }: RootStackScreenProps<"Names">) {
  const wallet = useWallet();
  const { state } = wallet;
  const names = useNames();
  const { busy, run } = useTask();
  const [step, setStep] = useState<NamesStep>({ at: "list" });
  const [sending, setSending] = useState<string | null>(null);
  const at = useRef(step);
  const go = (next: NamesStep) => {
    at.current = next;
    setStep(next);
  };
  const review = useTransactionReview(state, () => {
    go({ at: "list" });
    setSending(null);
  });

  usePreventRemove(step.at !== "list" || sending !== null, () => {
    if (sending === null) go(stepBefore(step));
  });
  const title = titleOf(step);
  useEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (sending !== null) return <Working label={sending} />;
  const flow: NamesFlow = {
    wallet,
    dashboardUrl: state.dashboardUrl,
    account: state.publicKey ?? "",
    balance: state.assetBalances[NATIVE_TOKEN_CONTRACT],
    names,
    review,
    run,
    at,
    go,
    setSending
  };
  return <Step flow={flow} step={step} busy={busy} />;
}

function Step({ flow, step, busy }: { flow: NamesFlow; step: NamesStep; busy: boolean }) {
  switch (step.at) {
    case "list":
      return <ListStep flow={flow} busy={busy} />;
    case "name":
      return <NameStep flow={flow} step={step} busy={busy} />;
    case "offer":
      return <OfferStep flow={flow} step={step} busy={busy} />;
    case "pictures":
      return <PicturesStep key={step.name} flow={flow} step={step} busy={busy} />;
    case "review":
      return <ReviewStep flow={flow} step={step} />;
  }
}

const ownedName = ({ names }: NamesFlow, text: string) => names.owned?.names.find(({ name }) => name === text);

function ListStep({ flow, busy }: Omit<StepProps<"list">, "step">) {
  const { account, names, wallet, go } = flow;
  const colors = useColors();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([names.reload(), wallet.refreshBalances()]).finally(() => setRefreshing(false));
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} colors={[colors.ink]} progressBackgroundColor={colors.raised} />}>
      <NameList
        account={account}
        offer={names.offer}
        owned={names.owned}
        error={names.error}
        busy={busy}
        retry={() => void names.reload()}
        open={(name) => go({ at: "name", name })}
        lookUp={(text) => void lookUp(flow, text)}
      />
    </Screen>
  );
}

function NameStep({ flow, step, busy }: StepProps<"name">) {
  const name = ownedName(flow, step.name);
  // It was transferred meanwhile.
  if (!name) return <ListStep flow={flow} busy={busy} />;
  return (
    <Screen>
      <NamePage
        account={flow.account}
        name={name}
        offer={flow.names.offer}
        busy={busy}
        choose={() => void openReview(flow, { kind: "choose", name: name.name })}
        openPictures={() => flow.go({ at: "pictures", name: name.name })}
        renew={() => flow.go({ at: "offer", change: { kind: "renew", name: name.name } })}
      />
    </Screen>
  );
}

function OfferStep({ flow, step: { change }, busy }: StepProps<"offer">) {
  const { offer } = flow.names;
  if (!offer) return <ListStep flow={flow} busy={busy} />;
  const action = isApproved(offer)
    ? <Button title="Review" loading={busy} onPress={() => void openReview(flow, change)} />
    : <Button title={`Approve ${offer.price} XIAN`} variant="sign" loading={busy} onPress={() => void approve(flow, change, offer)} />;
  return (
    <Screen footer={action}>
      <OfferPage account={flow.account} change={change} owned={ownedName(flow, change.name)} offer={offer} balance={flow.balance} />
    </Screen>
  );
}

function PicturesStep({ flow, step: { name }, busy }: StepProps<"pictures">) {
  const { account, wallet: { rpc } } = flow;
  const [pictures, setPictures] = useState<NftPicture[] | null>(null);
  useEffect(() => {
    let current = true;
    void ownedPictures(rpc.nameClient(), account).catch(() => []).then((found) => {
      if (current) setPictures(found);
    });
    return () => { current = false; };
  }, [rpc, account]);
  return (
    <Screen>
      <PicturesPage
        account={account}
        avatar={ownedName(flow, name)?.avatar ?? null}
        pictures={pictures}
        busy={busy}
        pick={(picture) => void openReview(flow, { kind: "picture", name, picture })}
        lookUp={(text) => void lookUpPicture(flow, name, text)}
        remove={() => void openReview(flow, { kind: "unpicture", name })}
      />
    </Screen>
  );
}

function ReviewStep({ flow, step }: Omit<StepProps<"review">, "busy">) {
  const { review, go } = flow;
  return (
    <Screen footer={<ReviewActions title={CHANGE_TEXT[step.change.kind].send} back="Cancel" review={review} send={() => sendChange(flow, step)} edit={() => go(step.from)} />}>
      <ReviewPage account={flow.account} step={step} offer={flow.names.offer} />
    </Screen>
  );
}
