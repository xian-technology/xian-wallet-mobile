import { fixedUnits } from "@xian-tech/dex";
import { fixed } from "@xian-tech/client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Keyboard, Pressable, TextInput, View } from "react-native";

import { Banner, Statement, type Tone } from "../components/Banner";
import { Button } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { Choices } from "../components/Choices";
import { Disclosure } from "../components/Disclosure";
import { Icon } from "../components/Icon";
import { usePressScale } from "../components/motion";
import { ReviewActions } from "../components/ReviewActions";
import { Group, Row } from "../components/Row";
import { Screen, Working } from "../components/Screen";
import { Sheet } from "../components/Sheet";
import { TokenAvatar } from "../components/TokenAvatar";
import { Txt } from "../components/Txt";
import { formatBalance, formatNumber } from "../lib/format";
import { formatFee } from "../lib/unused-chi";
import { assetSubline } from "../lib/assets";
import { fonts, RADIUS, themed, useColors, useScheme } from "../theme";
import {
  blockedIntermediateToken,
  buildDexQuote,
  deadlineFromNow,
  DEFAULT_DEADLINE_MINUTES,
  DEFAULT_SLIPPAGE_BPS,
  DEX_ROUTER,
  dexNetworkKey,
  type DexQuote,
  loadDexSnapshot,
  minReceived,
  amountError,
  runtimeFixedFromString,
  sortedDexTokens,
  tokenByContract,
  tokenSymbol,
  useSupportingFeeRoute,
  type WalletDexSnapshot,
  type WalletDexTokenInfo,
} from "../lib/dex";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../lib/rpc-client";
import { NATIVE_TOKEN_CONTRACT, estimateSpend, nativeShortfallMessage } from "../lib/native-fee";
import { useWallet } from "../lib/wallet-context";
import { saveDexAvailability } from "../lib/storage";
import { useTransactionReview } from "../lib/transaction-review";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded,
} from "../lib/transaction-notifications";
import { errorTap, lightTap, successTap } from "../lib/haptics";
import { useAmount } from "../lib/use-amount";
import type { RootStackScreenProps } from "../navigation/types";

type Step = "draft" | "review" | "approving" | "swapping";
type PickerKind = "from" | "to";

interface ReviewedSwap {
  snapshot: WalletDexSnapshot;
  fromToken: string;
  toToken: string;
  quote: DexQuote;
  function: string;
  kwargs: Record<string, unknown>;
  estimate: ChiEstimate;
  chiRate: number | null;
}

const SLIPPAGE_OPTIONS = [50, 100, 300, 500];
const DEADLINE_OPTIONS = [10, 20, 30, 60];

function formatTradeNumber(value: number | string): string {
  if (typeof value === "string") return formatBalance(value, 18);
  if (!Number.isFinite(value)) {
    return "-";
  }
  const normalized = Object.is(value, -0) ? 0 : value;
  const abs = Math.abs(normalized);
  const maximumFractionDigits = abs >= 1 ? 6 : 8;
  return formatNumber(normalized, {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  });
}

/** What fits a panel; the facts below it have the rest. */
function formatPanelAmount(value: string): string {
  const size = Number(value);
  return formatBalance(value, size >= 1000 ? 2 : size >= 1 ? 4 : 8);
}

function formatBps(bps: number): string {
  return percentText(bps / 100, bps % 100 === 0 ? 0 : 2);
}

function formatPriceImpact(value: number): string {
  return `${value >= 0 ? "-" : ""}${percentText(Math.abs(value), 0)}`;
}

function percentText(value: number, minimumFractionDigits: number): string {
  return `${formatNumber(value, {
    minimumFractionDigits,
    maximumFractionDigits: 2,
  })}%`;
}

function unavailableSnapshot(reason: string): WalletDexSnapshot {
  return {
    available: false,
    contract: DEX_ROUTER,
    pairsContract: "con_pairs",
    reason,
    tradeFeeBps: 30,
    maxHops: 3,
    pairs: [],
    tokens: [],
  };
}

function routeContracts(quote: DexQuote): string[] {
  return [
    quote.hops[0]?.fromToken,
    ...quote.hops.map((hop) => hop.toToken),
  ].filter((contract): contract is string => Boolean(contract));
}

function tradeSwapFunction(snapshot: WalletDexSnapshot, quote: DexQuote): string {
  return useSupportingFeeRoute(snapshot, quote)
    ? "swapExactTokensForTokensSupportingFeeOnTransferTokens"
    : "swapExactTokensForTokens";
}

export function TradeScreen({ navigation }: RootStackScreenProps<"Trade">) {
  const { state, rpc, refreshBalances, showToast, notifyActivityChanged } = useWallet();
  const styles = useStyles();
  const [step, setStep] = useState<Step>("draft");
  const review = useTransactionReview(state, () => setStep("draft"));
  const [snapshot, setSnapshot] = useState<WalletDexSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [fromToken, setFromToken] = useState("currency");
  const [toToken, setToToken] = useState("");
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [deadlineMinutes, setDeadlineMinutes] = useState(DEFAULT_DEADLINE_MINUTES);
  const [pickerKind, setPickerKind] = useState<PickerKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewedSwap, setReviewedSwap] = useState<ReviewedSwap | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

  const networkKey = dexNetworkKey(state);

  const latestState = useRef(state);
  latestState.current = state;
  /** What the wallet knows that the snapshot also shows. The state itself is new at every look at the balances. */
  const holdings = JSON.stringify([state.assetBalances, state.watchedAssets.map(({ contract, decimals }) => [contract, decimals])]);
  const latestHoldings = useRef(holdings);
  latestHoldings.current = holdings;
  const loadedHoldings = useRef(holdings);
  const loads = useRef(0);

  /** Loads markets, balances and allowances. Quietly, the page stays usable and keeps what it has if this fails. */
  const refreshSnapshot = useCallback(async (quiet = false) => {
    const id = ++loads.current;
    loadedHoldings.current = latestHoldings.current;
    if (!quiet) {
      setSnapshotLoading(true);
      setSnapshotError(null);
      setError(null);
    }
    const next = await loadDexSnapshot(latestState.current, rpc).catch((caught: unknown) =>
      unavailableSnapshot(caught instanceof Error ? caught.message : "Couldn't load DEX markets."));
    if (id !== loads.current || (quiet && !next.available)) return;
    setSnapshot(next);
    setSnapshotError(next.available ? null : next.reason ?? "DEX is not deployed on this network.");
    setSnapshotLoading(false);
    if (next.available) {
      await saveDexAvailability({ networkKey, contract: DEX_ROUTER, checkedAt: new Date().toISOString() })
        .catch(() => undefined); // Only remembers the answer for the next start.
    }
  }, [networkKey, rpc, state.publicKey]);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);

  useEffect(() => {
    // A load the user waits for goes first: a quiet one would replace its answer.
    if (!snapshotLoading && snapshot?.available && loadedHoldings.current !== holdings) void refreshSnapshot(true);
  }, [holdings, refreshSnapshot, snapshot, snapshotLoading]);

  const tokens = useMemo(() => sortedDexTokens(snapshot), [snapshot]);

  useEffect(() => {
    if (tokens.length === 0) {
      return;
    }
    const nextFrom = tokens.some((token) => token.contract === fromToken)
      ? fromToken
      : tokens.find((token) => token.contract === "currency")?.contract ?? tokens[0]!.contract;
    const nextTo =
      toToken &&
      toToken !== nextFrom &&
      tokens.some((token) => token.contract === toToken)
        ? toToken
        : tokens.find((token) => token.contract !== nextFrom)?.contract ?? "";
    if (nextFrom !== fromToken) {
      setFromToken(nextFrom);
    }
    if (nextTo !== toToken) {
      setToToken(nextTo);
    }
  }, [fromToken, toToken, tokens]);

  const from = tokenByContract(snapshot, fromToken);
  const { amount, isMax, setAmount, takeAll } = useAmount(from?.balance ?? "0");
  const quoteState = useMemo(() => quoteFor(snapshot, fromToken, toToken, amount), [amount, fromToken, snapshot, toToken]);

  const isTracked = (token: WalletDexTokenInfo | null) => state.watchedAssets.some(({ contract }) => contract === token?.contract);
  const to = tokenByContract(snapshot, toToken);
  const blocked = snapshot && quoteState.quote
    ? blockedIntermediateToken(snapshot, quoteState.quote)
    : null;
  const needsApproval = Boolean(from && quoteState.quote && fixedUnits(from.allowance) < fixedUnits(quoteState.quote.amountIn));
  const insufficient = Boolean(from && quoteState.quote && fixedUnits(from.balance) < fixedUnits(quoteState.quote.amountIn));
  const canReview = Boolean(quoteState.quote && !blocked && !needsApproval && !insufficient);

  const buildSwapKwargs = (quote: DexQuote): Record<string, unknown> => ({
    amountIn: fixed(quote.amountIn),
    amountOutMin: fixed(minReceived(quote, slippageBps)),
    path: quote.path,
    src: fromToken,
    to: state.publicKey,
    deadline: deadlineFromNow(deadlineMinutes),
  });

  const handleMax = () => {
    lightTap();
    takeAll();
    setReviewedSwap(null);
    setApprovalNotice(null);
  };

  const handleFlip = () => {
    lightTap();
    setFromToken(toToken);
    setToToken(fromToken);
    setAmount("");
    setReviewedSwap(null);
    setApprovalNotice(null);
  };

  const handleApprove = async () => {
    review.confirm(review.capture());
    if (!from || !quoteState.quote) {
      setError("Enter a valid trade amount.");
      return;
    }
    setStep("approving");
    setError(null);
    try {
      const material = await review.loadMaterial();
      const kwargs = {
        amount: fixed(quoteState.quote.amountIn),
        to: DEX_ROUTER,
      };
      const call = {
        contract: from.contract,
        function: "approve",
        kwargs,
      };
      const approvalEstimate = await rpc.estimateChi({ sender: material.state.publicKey, ...call });
      const result = await rpc.sendTransaction({
        privateKey: material.privateKey,
        ...call,
        chi: chiToSupply(approvalEstimate),
      });
      const sentShown = showTransactionSentToast(showToast, state.dashboardUrl, result, {
        sent: "Approval transaction sent.",
      });
      scheduleTransactionStatusToast(
        showToast,
        state.dashboardUrl,
        result,
        sentShown ? 1600 : 0,
        {
          finalized: "Approval finalized. Review and send the swap.",
          accepted: "Approval accepted. Review and send the swap.",
          failed: "Approval failed.",
        }
      );
      if (result.txHash && (result.finalized || !transactionFailed(result))) {
        notifyActivityChanged({ ...result, ...call, sender: material.state.publicKey });
      }
      if (transactionSucceeded(result)) {
        successTap();
        await refreshSnapshot();
        setApprovalNotice("Approval complete. Review and send the swap.");
        void refreshBalances();
      } else {
        if (transactionFailed(result)) errorTap();
        setApprovalNotice(null);
      }
    } catch (caught) {
      errorTap();
      const result: SendOutcome = {
        submitted: false,
        admission: "unknown",
        finalized: false,
        message: caught instanceof Error ? caught.message : "Approval failed",
      };
      scheduleTransactionStatusToast(showToast, state.dashboardUrl, result, 0, {
        failed: "Approval failed.",
      });
      setError(caught instanceof Error ? caught.message : "Approval failed");
      setApprovalNotice(null);
    } finally {
      setStep("draft");
    }
  };

  const handleReview = async (wanted = amount, canLower = isMax): Promise<void> => {
    const context = review.capture();
    if (!snapshot?.available) {
      await refreshSnapshot();
    }
    if (!snapshot?.available) {
      setError(snapshotError ?? "DEX market data is not loaded.");
      return;
    }
    const { quote, error: quoteError } = quoteFor(snapshot, fromToken, toToken, wanted);
    if (!quote) {
      setError(quoteError ?? "Enter a valid trade amount.");
      return;
    }
    if (from && fixedUnits(from.balance) < fixedUnits(quote.amountIn)) {
      setError(`Insufficient ${tokenSymbol(from)} balance.`);
      return;
    }
    if (from && fixedUnits(from.allowance) < fixedUnits(quote.amountIn)) {
      setError(`Approve ${tokenSymbol(from)} first.`);
      return;
    }
    const blockedToken = blockedIntermediateToken(snapshot, quote);
    if (blockedToken) {
      setError(`Route unavailable: ${blockedToken} is fee-on-transfer.`);
      return;
    }

    const fn = tradeSwapFunction(snapshot, quote);
    const kwargs = buildSwapKwargs(quote);
    setError(null);
    try {
      const { estimate, chiRate, shortfall } = await estimateSpend({
        balance: from?.contract === NATIVE_TOKEN_CONTRACT ? from.balance : null,
        amount: quote.amountIn,
        estimate: (value) => rpc.estimateChi({
          sender: state.publicKey!,
          contract: DEX_ROUTER,
          function: fn,
          kwargs: value === quote.amountIn ? kwargs : buildSwapKwargs(quoteFor(snapshot, fromToken, toToken, value).quote!),
        }),
        chiRate: rpc.getChiRate(),
      });
      if (shortfall && canLower && shortfall.max !== "0") {
        setAmount(shortfall.max);
        return await handleReview(shortfall.max, false);
      }
      if (shortfall) {
        setError(nativeShortfallMessage(shortfall));
        return;
      }
      if (!review.confirm(context)) return;
      setReviewedSwap({
        snapshot, fromToken, toToken, quote, function: fn, kwargs,
        estimate, chiRate,
      });
      lightTap();
      setStep("review");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Estimation failed.");
    }
  };

  const handleSend = async () => {
    if (!reviewedSwap) {
      setStep("draft");
      return;
    }
    setStep("swapping");
    try {
      const material = await review.loadMaterial();
      const { function: fn, kwargs, estimate } = reviewedSwap;
      const call = { contract: DEX_ROUTER, function: fn, kwargs };
      const result = await rpc.sendTransaction({
        privateKey: material.privateKey,
        ...call,
        chi: chiToSupply(estimate),
      });
      const sentShown = showTransactionSentToast(showToast, state.dashboardUrl, result, {
        sent: "Swap transaction sent.",
      });
      scheduleTransactionStatusToast(
        showToast,
        state.dashboardUrl,
        result,
        sentShown ? 1600 : 0,
        {
          finalized: "Swap finalized.",
          accepted: "Swap accepted.",
          failed: "Swap failed.",
        }
      );
      if (result.txHash && (result.finalized || !transactionFailed(result))) {
        notifyActivityChanged({ ...result, ...call, sender: material.state.publicKey });
      }
      if (transactionSucceeded(result)) {
        successTap();
        void refreshBalances();
        setAmount("");
        setReviewedSwap(null);
        setApprovalNotice(null);
        setStep("draft");
        navigation.navigate("Main");
      } else {
        if (transactionFailed(result)) errorTap();
        setStep("review");
      }
      return result;
    } catch (caught) {
      errorTap();
      const result: SendOutcome = {
        submitted: false,
        admission: "unknown",
        finalized: false,
        message: caught instanceof Error ? caught.message : "Swap failed",
      };
      scheduleTransactionStatusToast(showToast, state.dashboardUrl, result, 0, {
        failed: "Swap failed.",
      });
      setError(caught instanceof Error ? caught.message : "Swap failed");
      setStep("review");
    }
  };

  const selectToken = (token: WalletDexTokenInfo) => {
    lightTap();
    if (pickerKind === "from") {
      setFromToken(token.contract);
      if (token.contract === toToken) {
        setToToken(fromToken);
      }
      setAmount("");
    } else {
      setToToken(token.contract);
      if (token.contract === fromToken) {
        setFromToken(toToken);
      }
    }
    setReviewedSwap(null);
    setApprovalNotice(null);
    setPickerKind(null);
  };

  if (step === "approving" || step === "swapping") {
    return <Working label={step === "approving" ? "Approving…" : "Swapping…"} />;
  }

  if (step === "review" && reviewedSwap) {
    const { snapshot, fromToken, toToken, quote, function: fn, kwargs, estimate, chiRate } = reviewedSwap;
    const reviewFrom = tokenByContract(snapshot, fromToken);
    const reviewTo = tokenByContract(snapshot, toToken);
    const minOut = (kwargs.amountOutMin as { __fixed__: string }).__fixed__;
    const impact = Number(quote.priceImpact) * 100;
    return (
      <Screen
        footer={
          <>
            {error && <Banner tone="danger">{error}</Banner>}
            <ReviewActions title="Send swap" review={review} send={handleSend} edit={() => setStep("draft")} />
          </>
        }
      >
        <Statement
          lead={<TokenPair from={reviewFrom} to={reviewTo} />}
          title={`${formatTradeNumber(quote.amountIn)} ${tokenSymbol(reviewFrom)}`}
          note={`for about ${formatTradeNumber(quote.amountOut)} ${tokenSymbol(reviewTo)}`}
        />
        <Card title="Swap summary">
          <Fact label="You pay with" value={fromToken} mono />
          <Fact label="You receive" value={toToken} mono />
          <Fact label="At least" value={`${formatTradeNumber(minOut)} ${tokenSymbol(reviewTo)}`} />
          <Fact label="Price impact" value={formatPriceImpact(impact)} tone={impactTone(impact)} />
          <Fact label="Route" value={routeText(snapshot, quote)} />
        </Card>
        <Card>
          <Fact label="Fee" value={formatFee(estimate.estimated, chiRate)} />
          <Fact label="Call" value={`${DEX_ROUTER}.${fn}`} mono />
        </Card>
      </Screen>
    );
  }

  const quote = quoteState.quote;
  const priceImpact = quote ? Number(quote.priceImpact) * 100 : 0;
  const primaryLabel = snapshotLoading
    ? "Loading markets…"
    : tokens.length < 2
      ? "No swap tokens"
      : !quote
        ? quoteState.error && !amountError(amount) ? "No route" : "Enter amount"
        : insufficient
          ? `Not enough ${tokenSymbol(from)}`
          : blocked
            ? "Route unavailable"
            : needsApproval
              ? `Approve ${tokenSymbol(from)}`
              : "Review swap";
  const notices: Array<{ tone: Tone; text: string } | false> = [
    snapshotError !== null && { tone: "warning", text: snapshotError },
    approvalNotice !== null && canReview && { tone: "ok", text: approvalNotice },
    quoteState.error !== null && { tone: "warning", text: quoteState.error },
    blocked !== null && { tone: "danger", text: `Route unavailable: ${blocked} is fee-on-transfer.` },
    priceImpact >= HIGH_IMPACT && { tone: "danger", text: "This trade moves the price a lot. Consider a smaller one." },
    error !== null && { tone: "danger", text: error }
  ];
  const choices = tokens.filter((token) => token.contract !== (pickerKind === "from" ? toToken : fromToken));
  const chosen = pickerKind === "from" ? fromToken : toToken;
  const openPicker = (kind: PickerKind) => () => {
    lightTap();
    Keyboard.dismiss();
    setPickerKind(kind);
  };

  return (
    <Screen
      footer={
        <Button
          title={primaryLabel}
          variant={needsApproval && !insufficient && !blocked ? "sign" : "primary"}
          onPress={() => void (needsApproval ? handleApprove() : handleReview())}
          loading={snapshotLoading}
          disabled={snapshotLoading || (!canReview && !needsApproval)}
        />
      }
    >
      <View style={styles.sides}>
        <TradeSide
          label="You pay"
          token={from}
          amount={amount}
          onMax={handleMax}
          onAmountChange={(value) => {
            setAmount(value);
            setReviewedSwap(null);
            setApprovalNotice(null);
          }}
          onSelectToken={openPicker("from")}
          tracked={isTracked(from)}
        />
        <FlipButton onPress={handleFlip} />
        <TradeSide
          label="You receive"
          token={to}
          amount={quote ? formatPanelAmount(quote.amountOut) : ""}
          onSelectToken={openPicker("to")}
          tracked={isTracked(to)}
        />
      </View>

      {notices.map((notice) => notice && <Banner key={notice.text} tone={notice.tone}>{notice.text}</Banner>)}

      {quote && (
        <Card>
          <Fact label="Rate" value={`1 ${tokenSymbol(from)} ≈ ${formatTradeNumber(Number(quote.amountOut) / Number(quote.amountIn))} ${tokenSymbol(to)}`} />
          <Fact label="You receive at least" value={`${formatTradeNumber(minReceived(quote, slippageBps))} ${tokenSymbol(to)}`} />
          <Fact label="Price impact" value={formatPriceImpact(priceImpact)} tone={impactTone(priceImpact)} />
          <Fact label="DEX fee" value={formatBps(quote.feeBps)} />
          <Fact label="Route" value={routeText(snapshot, quote)} />
        </Card>
      )}

      <Disclosure title={`Limits: ${formatBps(slippageBps)} slippage, ${deadlineMinutes} min`}>
        <Choices
          label="Slippage"
          options={SLIPPAGE_OPTIONS}
          value={slippageBps}
          format={formatBps}
          onChange={(next) => {
            setSlippageBps(next);
            setReviewedSwap(null);
          }}
        />
        <Choices
          label="Deadline"
          options={DEADLINE_OPTIONS}
          value={deadlineMinutes}
          format={(minutes) => `${minutes} min`}
          onChange={(next) => {
            setDeadlineMinutes(next);
            setReviewedSwap(null);
          }}
        />
        <Button title="Reload markets" icon="refresh-cw" variant="ghost" onPress={() => { lightTap(); void refreshSnapshot(); }} />
      </Disclosure>

      <Sheet visible={pickerKind !== null} title={pickerKind === "from" ? "You pay with" : "You receive"} onClose={() => setPickerKind(null)}>
        <Group>
          {choices.map((token) => (
            <Row
              key={token.contract}
              title={tokenSymbol(token)}
              note={assetSubline(token)}
              value={formatTradeNumber(token.balance)}
              lead={<DexTokenAvatar token={token} tracked={isTracked(token)} />}
              selected={token.contract === chosen}
              onPress={() => selectToken(token)}
            />
          ))}
        </Group>
      </Sheet>
    </Screen>
  );
}

/** The quote for an amount as typed: none, and no error, while there is nothing to quote. */
function quoteFor(
  snapshot: WalletDexSnapshot | null,
  fromToken: string,
  toToken: string,
  amount: string
): { quote: DexQuote | null; error: string | null } {
  const parsed = runtimeFixedFromString(amount);
  if (!snapshot?.available || !parsed || parsed.__fixed__ === "0") {
    return { quote: null, error: amountError(amount) };
  }
  if (!fromToken || !toToken) {
    return { quote: null, error: "Select both tokens." };
  }
  if (fromToken === toToken) {
    return { quote: null, error: "Tokens must differ." };
  }
  const quote = buildDexQuote(snapshot, fromToken, toToken, parsed.__fixed__);
  return { quote, error: quote ? null : "No pool swaps this amount between these tokens." };
}

const HIGH_IMPACT = 5;
const NOTABLE_IMPACT = 1.5;

function impactTone(impact: number): "danger" | "warning" | undefined {
  if (impact >= HIGH_IMPACT) return "danger";
  return impact >= NOTABLE_IMPACT ? "warning" : undefined;
}

function routeText(snapshot: WalletDexSnapshot | null, quote: DexQuote): string {
  return routeContracts(quote)
    .map((contract) => tokenSymbol(tokenByContract(snapshot, contract)) || contract.slice(0, 6))
    .join(" → ");
}

function DexTokenAvatar({ token, tracked, size = 34 }: { token: WalletDexTokenInfo; tracked: boolean; size?: number }) {
  return (
    <TokenAvatar contract={token.contract} symbol={tokenSymbol(token)} icon={token.logoUrl ?? token.logoSvg ?? undefined} tracked={tracked} size={size} />
  );
}

function TokenPair({ from, to }: { from: WalletDexTokenInfo | null; to: WalletDexTokenInfo | null }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      {from && <DexTokenAvatar token={from} tracked={false} size={44} />}
      <Icon name="arrow-right" size={18} color={colors.muted} />
      {to && <DexTokenAvatar token={to} tracked={false} size={44} />}
    </View>
  );
}

function FlipButton({ onPress }: { onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const press = usePressScale(0.88);
  return (
    <View style={styles.flipLine}>
      <Animated.View style={press.style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Swap the two sides"
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={styles.flip}
        >
          <Icon name="repeat" size={17} color={colors.ink} style={{ transform: [{ rotate: "90deg" }] }} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

interface TradeSideProps {
  label: string;
  token: WalletDexTokenInfo | null;
  tracked: boolean;
  amount: string;
  /** Without it the amount is the quote's, not the user's. */
  onAmountChange?: (value: string) => void;
  onMax?: () => void;
  onSelectToken: () => void;
}

function TradeSide({ label, token, tracked, amount, onAmountChange, onMax, onSelectToken }: TradeSideProps) {
  const colors = useColors();
  const styles = useStyles();
  const scheme = useScheme();
  const symbol = tokenSymbol(token) || "Token";
  return (
    <View style={[styles.side, onAmountChange && styles.sideEditable]}>
      <View style={styles.sideHead}>
        {/* Android cuts the last word of a label that has only the room it asked for. */}
        <Txt kind="label" tone="muted" style={{ flex: 1 }}>{label}</Txt>
        {token && <Txt kind="note" tone="muted" numberOfLines={1}>{`${formatTradeNumber(token.balance)} available`}</Txt>}
      </View>
      <View style={styles.sideBody}>
        <TextInput
          accessibilityLabel={label}
          value={amount}
          onChangeText={onAmountChange}
          editable={onAmountChange !== undefined}
          placeholder="0.00"
          placeholderTextColor={colors.muted}
          selectionColor={colors.seal}
          keyboardAppearance={scheme}
          keyboardType="decimal-pad"
          style={styles.sideAmount}
        />
        {onMax && <Button title="Max" variant="secondary" small onPress={onMax} />}
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${symbol}. Change`} onPress={onSelectToken} style={styles.token}>
          {token && <DexTokenAvatar token={token} tracked={tracked} size={26} />}
          <Txt kind="title" numberOfLines={1} style={{ maxWidth: 90 }}>{symbol}</Txt>
          <Icon name="chevron-down" size={15} color={colors.muted} />
        </Pressable>
      </View>
      {token && <Txt kind="mono" tone="muted" numberOfLines={1} style={{ fontSize: 11.5 }}>{token.contract}</Txt>}
    </View>
  );
}

const useStyles = themed((colors) => ({
  sides: { gap: 8 },
  side: { gap: 6, padding: 15, borderRadius: RADIUS + 2, borderCurve: "continuous", borderWidth: 1, borderColor: "transparent", backgroundColor: colors.sunken },
  sideEditable: { borderColor: colors.line2, backgroundColor: colors.raised },
  sideHead: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  sideBody: { flexDirection: "row", alignItems: "center", gap: 8 },
  sideAmount: { flex: 1, minWidth: 0, paddingVertical: 6, color: colors.ink, fontFamily: fonts.display, fontSize: 27, letterSpacing: -1 },
  token: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, paddingLeft: 7, paddingRight: 11, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  flipLine: { zIndex: 1, alignItems: "center", marginVertical: -22 },
  flip: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: colors.line2, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }
}));
