import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { normalizeXianRecipient, xianName, type NamedAccount } from "@xian-tech/client";
import { shortAddress } from "../components/Address";
import { AppDialog } from "../components/AppDialog";
import { Banner, Empty, Statement } from "../components/Banner";
import { Button, IconButton } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { Icon } from "../components/Icon";
import { CODE_INPUT, Input } from "../components/Input";
import { ReviewActions } from "../components/ReviewActions";
import { Group, Row } from "../components/Row";
import { Screen, Working } from "../components/Screen";
import { AccountSeal } from "../components/Seal";
import { Sheet } from "../components/Sheet";
import { TokenAvatar } from "../components/TokenAvatar";
import { Txt } from "../components/Txt";
import { formatBalance } from "../lib/format";
import { formatFee } from "../lib/unused-chi";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../lib/rpc-client";
import { NATIVE_TOKEN_CONTRACT, estimateSpend, nativeShortfallMessage } from "../lib/native-fee";
import { useWallet } from "../lib/wallet-context";
import { useTransactionReview } from "../lib/transaction-review";
import { assetSubline, assetSymbol, visibleAssetsForActiveNetwork } from "../lib/assets";
import { lightTap, successTap, errorTap } from "../lib/haptics";
import {
  formatRuntimeInput,
  isRecognizedXianRecipient,
  parseAmountInput,
  type RuntimeNumeric
} from "../lib/runtime-input";
import { AMOUNT_HINT } from "../lib/dex";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded,
} from "../lib/transaction-notifications";
import { useAmount } from "../lib/use-amount";
import type { RootStackScreenProps } from "../navigation/types";
import { fonts, themed, useColors } from "../theme";

interface ReviewedTransfer {
  call: { contract: string; function: "transfer"; kwargs: { to: string; amount: RuntimeNumeric } };
  recipient: NamedAccount;
  tokenSymbol: string;
  estimate: ChiEstimate;
  chiRate: number | null;
}

type Step = { phase: "draft" } | { phase: "review" | "sending"; transfer: ReviewedTransfer };

export function SendScreen({ navigation, route }: RootStackScreenProps<"Send">) {
  const { state, rpc, refreshBalances, showToast, notifyActivityChanged } = useWallet();
  const colors = useColors();
  const styles = useStyles();
  const [step, setStep] = useState<Step>({ phase: "draft" });
  const [selectedToken, setSelectedToken] = useState(route.params?.token ?? "currency");
  const [showTokenPicker, setShowTokenPicker] = useState(false);
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [unrecognizedRecipient, setUnrecognizedRecipient] = useState<string | null>(null);
  const review = useTransactionReview(state, () => setStep({ phase: "draft" }));

  const visibleTokens = visibleAssetsForActiveNetwork(state);
  const activeToken = visibleTokens.some((asset) => asset.contract === selectedToken)
    ? selectedToken
    : visibleTokens.find((asset) => asset.contract === "currency")?.contract ?? visibleTokens[0]?.contract ?? "currency";
  useEffect(() => {
    if (activeToken !== selectedToken) {
      setSelectedToken(activeToken);
    }
  }, [activeToken, selectedToken]);
  const tokenAsset = state.watchedAssets.find((a) => a.contract === activeToken);
  const tokenSymbol = assetSymbol(tokenAsset ?? { contract: activeToken });
  const tokenBal = state.assetBalances[activeToken] ?? "0";
  const { amount, isMax, setAmount, takeAll } = useAmount(tokenBal === "null" ? "0" : tokenBal);

  const handleMax = () => { lightTap(); takeAll(); };

  const startReview = async (typed: string, confirmed = false, wanted = amount, canLower = isMax): Promise<void> => {
    const context = review.capture();
    const parsedAmount = parseAmountInput(wanted);
    if (parsedAmount == null) { setError(AMOUNT_HINT); return; }
    setError(null); setEstimating(true);
    try {
      const recipient = (await rpc.lookupAccount(typed)) ?? { account: typed, name: null, image: null };
      if (recipient.account === state.publicKey) {
        setError("You can't send tokens to your own address.");
        return;
      }
      if (!confirmed && !isRecognizedXianRecipient(recipient.account)) {
        setUnrecognizedRecipient(typed);
        return;
      }
      const transferOf = (value: RuntimeNumeric): ReviewedTransfer["call"] => ({
        contract: activeToken,
        function: "transfer",
        kwargs: { to: recipient.account, amount: value }
      });
      const { estimate, chiRate, shortfall } = await estimateSpend({
        balance: activeToken === NATIVE_TOKEN_CONTRACT ? state.assetBalances[NATIVE_TOKEN_CONTRACT] : null,
        amount: formatRuntimeInput(parsedAmount),
        estimate: (value) => rpc.estimateChi({ sender: state.publicKey!, ...transferOf(parseAmountInput(value)!) }),
        chiRate: rpc.getChiRate(),
      });
      if (shortfall && canLower && shortfall.max !== "0") {
        setAmount(shortfall.max);
        return await startReview(typed, confirmed, shortfall.max, false);
      }
      if (shortfall) { setError(nativeShortfallMessage(shortfall)); return; }
      if (!review.confirm(context)) return;
      lightTap();
      setStep({ phase: "review", transfer: { call: transferOf(parsedAmount), recipient, tokenSymbol, estimate, chiRate } });
    } catch (e) { setError(e instanceof Error ? e.message : "Estimation failed"); }
    finally { setEstimating(false); }
  };

  const handleReview = async () => {
    if (/^xmi1:/i.test(to.trim())) {
      setError("This is a private invoice. Use Pay privately instead.");
      return;
    }
    const trimmedTo = normalizeXianRecipient(to);
    setTo(trimmedTo);
    if (!trimmedTo) { setError("Enter who receives it."); return; }
    await startReview(trimmedTo);
  };

  const handleConfirmUnrecognizedRecipient = () => {
    const recipient = unrecognizedRecipient;
    setUnrecognizedRecipient(null);
    if (recipient) {
      void startReview(recipient, true);
    }
  };

  const handleSend = async (transfer: ReviewedTransfer) => {
    setStep({ phase: "sending", transfer });
    const { call, estimate } = transfer;
    try {
      const material = await review.loadMaterial();
      const r = await rpc.sendTransaction({ privateKey: material.privateKey, ...call, chi: chiToSupply(estimate) });
      const sentShown = showTransactionSentToast(showToast, state.dashboardUrl, r);
      scheduleTransactionStatusToast(showToast, state.dashboardUrl, r, sentShown ? 1600 : 0);
      if (r.txHash && (r.finalized || !transactionFailed(r))) {
        notifyActivityChanged({ ...r, ...call, sender: material.state.publicKey });
      }
      if (transactionSucceeded(r)) {
        successTap();
        void refreshBalances();
        setStep({ phase: "draft" });
        setTo("");
        setAmount("");
        navigation.navigate("Main");
      } else if (transactionFailed(r)) {
        errorTap();
      }
      return r;
    } catch (e) {
      errorTap();
      const r: SendOutcome = {
        submitted: false,
        admission: "unknown",
        finalized: false,
        message: e instanceof Error ? e.message : "Failed",
      };
      scheduleTransactionStatusToast(showToast, state.dashboardUrl, r, 0);
    } finally {
      setStep(current => current.phase === "sending" && current.transfer === transfer
        ? { phase: "review", transfer }
        : current);
    }
  };

  if (step.phase === "sending") {
    return <Working label="Sending…" />;
  }

  if (step.phase === "review") {
    const { transfer } = step;
    const { call, recipient, estimate, chiRate } = transfer;
    const asset = { contract: call.contract, symbol: transfer.tokenSymbol };
    const contact = state.contacts.find(({ address }) => address === call.kwargs.to);
    return (
      <Screen footer={<ReviewActions review={review} send={() => handleSend(transfer)} edit={() => setStep({ phase: "draft" })} />}>
        <Statement
          lead={<TokenAvatar {...asset} icon={tokenAsset?.icon} tracked size={52} />}
          title={`${formatRuntimeInput(call.kwargs.amount)} ${transfer.tokenSymbol}`}
          note="Check every detail. A transfer cannot be undone."
        />
        <Card>
          {contact && <Fact label="Contact" value={contact.name} />}
          {recipient.name && (
            // A web picture would show its server who is about to pay; one from the chain does not.
            <Fact
              label="Name"
              value={recipient.name}
              lead={<AccountSeal address={recipient.account} image={recipient.image?.startsWith("data:") ? recipient.image : null} size={22} />}
            />
          )}
          <Fact label="To" value={call.kwargs.to} mono />
          <Fact label="Network" value={state.activeNetworkName ?? "Unknown"} />
          <Fact label="Fee" value={formatFee(estimate.estimated, chiRate)} />
          <Fact label="Call" value={`${call.contract}.${call.function}`} mono />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <>
          {error && <Banner tone="danger">{error}</Banner>}
          <Button title="Review" onPress={handleReview} loading={estimating} />
        </>
      }
    >
      <View style={styles.amount}>
        <Input
          accessibilityLabel="Amount"
          value={amount}
          onChangeText={setAmount}
          placeholder="0.00"
          keyboardType="decimal-pad"
          style={styles.amountInput}
          end={<Button title="Max" variant="secondary" small onPress={handleMax} />}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Token: ${tokenSymbol}. Change`}
          onPress={() => { lightTap(); Keyboard.dismiss(); setShowTokenPicker(true); }}
          style={styles.token}
        >
          <TokenAvatar contract={activeToken} symbol={tokenSymbol} icon={tokenAsset?.icon} tracked size={34} />
          <View style={{ flex: 1 }}>
            <Txt kind="title" numberOfLines={1}>{tokenSymbol}</Txt>
            <Txt kind="note" tone="muted" numberOfLines={1}>{`${formatBalance(tokenBal, 8)} available`}</Txt>
          </View>
          <Icon name="chevron-down" size={18} color={colors.muted} />
        </Pressable>
      </View>

      <Input
        {...CODE_INPUT}
        label="To"
        value={to}
        onChangeText={setTo}
        placeholder="Name or address"
        end={<IconButton icon="book" label="Choose a contact" onPress={() => { lightTap(); Keyboard.dismiss(); setShowContacts(true); }} />}
      />

      <Group>
        {activeToken === NATIVE_TOKEN_CONTRACT && (
          <Row
            title="Pay privately"
            note="With an invoice from the recipient"
            icon="shield"
            leads="in"
            onPress={() => { Keyboard.dismiss(); navigation.navigate("PrivatePayments", { section: "send" }); }}
          />
        )}
        <Row
          title="Contract call"
          note="Call any function of a contract"
          icon="code"
          leads="in"
          onPress={() => { Keyboard.dismiss(); navigation.navigate("AdvancedTx"); }}
        />
      </Group>

      <Sheet visible={showContacts} title="Contacts" onClose={() => setShowContacts(false)}>
        {state.contacts.length === 0 && (
          <Empty icon="book" title="No contacts yet">Save the addresses you send to, so you can pick them by name.</Empty>
        )}
        <Group>
          {state.contacts.map((contact) => (
            <Row
              key={contact.id}
              title={contact.name}
              note={shortAddress(contact.address)}
              noteMono
              lead={<AccountSeal address={contact.address} />}
              onPress={() => { setTo(contact.address); setShowContacts(false); }}
            />
          ))}
        </Group>
        <Group>
          <Row title="Manage contacts" icon="edit-2" leads="in" onPress={() => { setShowContacts(false); navigation.navigate("Contacts"); }} />
        </Group>
      </Sheet>

      <Sheet visible={showTokenPicker} title="What do you send?" onClose={() => setShowTokenPicker(false)}>
        <Group>
          {visibleTokens.map((asset) => (
            <Row
              key={asset.contract}
              title={assetSymbol(asset)}
              note={assetSubline(asset)}
              value={formatBalance(state.assetBalances[asset.contract], asset.decimals)}
              lead={<TokenAvatar contract={asset.contract} symbol={assetSymbol(asset)} icon={asset.icon} tracked size={34} />}
              selected={asset.contract === activeToken}
              onPress={() => { setSelectedToken(asset.contract); setShowTokenPicker(false); }}
            />
          ))}
        </Group>
      </Sheet>

      <AppDialog
        visible={unrecognizedRecipient != null}
        title="Check the recipient"
        message={`${unrecognizedRecipient && xianName(unrecognizedRecipient)
          ? "Nobody on this network has this name."
          : "This is neither a Xian address nor a contract name."} Funds sent to a wrong recipient are lost.`}
        onRequestClose={() => setUnrecognizedRecipient(null)}
        actions={[
          { title: "Cancel", variant: "secondary", onPress: () => setUnrecognizedRecipient(null) },
          { title: "Send anyway", variant: "danger", onPress: handleConfirmUnrecognizedRecipient }
        ]}
      >
        <Txt kind="mono">{unrecognizedRecipient}</Txt>
      </AppDialog>
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  amount: { gap: 10 },
  // Padded, not given a height: iOS would cut the placeholder.
  amountInput: { fontFamily: fonts.display, fontSize: 28, letterSpacing: -1, paddingVertical: 17 },
  token: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: colors.sunken
  }
}));
