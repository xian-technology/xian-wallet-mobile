import React, { useState, useEffect, useRef } from "react";
import { ActivityIndicator, View } from "react-native";
import { Banner } from "../components/Banner";
import { Button } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { Choices } from "../components/Choices";
import { CODE_INPUT, Input } from "../components/Input";
import { ReviewActions } from "../components/ReviewActions";
import { Screen, Working } from "../components/Screen";
import { Txt } from "../components/Txt";
import { UnusedChiBanner } from "../components/UnusedChiBanner";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../lib/rpc-client";
import { formatArgument } from "../lib/activity-view";
import { formatFee } from "../lib/unused-chi";
import { useWallet } from "../lib/wallet-context";
import { useTransactionReview } from "../lib/transaction-review";
import { lightTap, successTap, errorTap } from "../lib/haptics";
import { parsePositiveIntegerInput, parseTypedInput, TYPED_INPUT_HINTS } from "../lib/runtime-input";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded,
} from "../lib/transaction-notifications";
import type { RootStackScreenProps } from "../navigation/types";
import { useColors } from "../theme";

interface ReviewedCall {
  call: { contract: string; function: string; kwargs: Record<string, unknown> };
  chi: number | bigint;
  manualEstimate: ChiEstimate | null;
}

type Step = { phase: "draft" } | { phase: "review" | "sending"; transaction: ReviewedCall };

interface ContractMethod {
  name: string;
  arguments: Array<{ name: string; type: string }>;
}

interface Arg { id: string; name: string; value: string; type: string; fixed?: boolean; }

function parseKwargs(args: Arg[]): Record<string, unknown> {
  const kw: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const a of args) {
    if (!a.name.trim()) continue;
    try {
      kw[a.name] = parseTypedInput(a.value, a.type);
    } catch (e) {
      throw new Error(`${a.name}: ${e instanceof Error ? e.message : `Enter a ${a.type}.`}`);
    }
  }
  return kw;
}

export function AdvancedTxScreen({ navigation }: RootStackScreenProps<"AdvancedTx">) {
  const { state, rpc, refreshBalances, showToast, notifyActivityChanged } = useWallet();
  const colors = useColors();
  const [step, setStep] = useState<Step>({ phase: "draft" });
  const review = useTransactionReview(state, () => setStep({ phase: "draft" }));
  const [contract, setContract] = useState("");
  const [func, setFunc] = useState("");
  const [args, setArgs] = useState<Arg[]>([]);
  const [chi, setChi] = useState("");
  const [chiRate, setChiRate] = useState<number | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [methods, setMethods] = useState<ContractMethod[]>([]);
  const [methodsLoading, setMethodsLoading] = useState(false);
  const [methodsError, setMethodsError] = useState<string | null>(null);
  const methodsGen = useRef(0);

  const loadChiRate = () => {
    setChiRate(null);
    void rpc.getChiRate()
      .then(setChiRate)
      .catch(() => setChiRate(null));
  };

  // Load methods when contract changes (debounced + generation-guarded so late
  // responses can't overwrite newer input).
  useEffect(() => {
    const c = contract.trim();
    if (!c) {
      methodsGen.current += 1;
      setMethods([]);
      setMethodsError(null);
      setMethodsLoading(false);
      return;
    }
    const gen = ++methodsGen.current;
    const timer = setTimeout(async () => {
      setMethodsLoading(true);
      setMethodsError(null);
      try {
        const result = await rpc.getContractMethods(c);
        if (gen !== methodsGen.current) return;
        setMethods(result);
        if (result.length === 0) setMethodsError("This network has no contract with that name.");
        // The function of the contract before this one is no longer on the page.
        else setFunc((chosen) => (result.some(({ name }) => name === chosen) ? chosen : ""));
      } catch (e) {
        if (gen !== methodsGen.current) return;
        setMethods([]);
        setMethodsError(`${e instanceof Error ? e.message : "Failed to load contract functions"}. Enter the function name yourself.`);
      } finally {
        if (gen === methodsGen.current) setMethodsLoading(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [contract, state.rpcUrl, rpc]);

  // Update args when function changes
  useEffect(() => {
    const m = methods.find((method) => method.name === func);
    setArgs((m?.arguments ?? []).map((a) => ({ id: a.name, name: a.name, value: "", type: a.type || "str", fixed: true })));
  }, [func, methods]);

  // What was wrong is being put right.
  useEffect(() => setError(null), [contract, func, args, chi]);

  const updateArg = (id: string, val: string) => setArgs(args.map((a) => a.id === id ? { ...a, value: val } : a));

  const handleReview = async () => {
    const context = review.capture();
    const contractName = contract.trim();
    const functionName = func.trim();
    if (!contractName || !functionName) { setError("Contract and function are required."); return; }
    let kw: Record<string, unknown>;
    try {
      kw = parseKwargs(args);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid contract arguments.");
      return;
    }
    const manualBudget = parsePositiveIntegerInput(chi);
    if (chi.trim() && manualBudget == null) {
      setError("Chi must be a positive integer.");
      return;
    }

    const call = { contract: contractName, function: functionName, kwargs: kw };
    setError(null);
    setEstimating(true);
    try {
      const simulation = rpc.estimateChi({ sender: state.publicKey!, ...call });
      // A manual budget can proceed without the optional unused-chi estimate.
      const estimate = manualBudget == null ? await simulation : await simulation.catch(() => null);
      if (!review.confirm(context)) return;
      const transaction = {
        call,
        chi: manualBudget ?? chiToSupply(estimate),
        manualEstimate: manualBudget == null ? null : estimate
      };
      loadChiRate();
      lightTap();
      setStep({ phase: "review", transaction });
    } catch (e) { setError(e instanceof Error ? e.message : "Estimation failed"); }
    finally { setEstimating(false); }
  };

  const handleSend = async (transaction: ReviewedCall) => {
    setStep({ phase: "sending", transaction });
    const { call, chi: supplied } = transaction;
    try {
      const material = await review.loadMaterial();
      const r = await rpc.sendTransaction({ privateKey: material.privateKey, ...call, chi: supplied });
      const sentShown = showTransactionSentToast(showToast, state.dashboardUrl, r);
      scheduleTransactionStatusToast(showToast, state.dashboardUrl, r, sentShown ? 1600 : 0);
      if (r.txHash && (r.finalized || !transactionFailed(r))) {
        notifyActivityChanged({ ...r, ...call, sender: material.state.publicKey });
      }
      if (transactionSucceeded(r)) {
        successTap();
        void refreshBalances();
        setStep({ phase: "draft" });
        setChiRate(null);
        setContract("");
        setFunc("");
        setArgs([]);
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
      setStep(current => current.phase === "sending" && current.transaction === transaction
        ? { phase: "review", transaction }
        : current);
    }
  };

  if (step.phase === "sending") {
    return <Working label="Sending…" />;
  }

  if (step.phase === "review") {
    const { transaction } = step;
    const { call, chi: supplied, manualEstimate } = transaction;
    const argumentsGiven = Object.entries(call.kwargs);
    return (
      <Screen footer={<ReviewActions review={review} send={() => handleSend(transaction)} edit={() => setStep({ phase: "draft" })} />}>
        <Txt tone="muted">Check every detail. Your account signs this call.</Txt>
        <Card>
          <Fact label="Contract" value={call.contract} mono />
          <Fact label="Function" value={call.function} mono />
          <Fact label="Network" value={state.activeNetworkName ?? "Unknown"} />
          <Fact label="Fee limit" value={formatFee(supplied, chiRate)} />
        </Card>
        <Card title="Arguments">
          {argumentsGiven.length === 0 && <Txt kind="note" tone="muted">This call has none.</Txt>}
          {argumentsGiven.map(([name, value]) => (
            <Fact key={name} label={name} value={formatArgument(value)} mono />
          ))}
        </Card>
        {typeof supplied === "number" && manualEstimate ? (
          <UnusedChiBanner
            supplied={supplied}
            estimate={manualEstimate}
            chiRate={chiRate}
            onUseEstimate={() => {
              lightTap();
              setChi("");
              setStep({ phase: "review", transaction: { call, chi: manualEstimate.supply, manualEstimate: null } });
            }}
          />
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <>
          {error && <Banner tone="danger">{error}</Banner>}
          <Button title="Review transaction" onPress={handleReview} loading={estimating} />
        </>
      }
    >
      <Input {...CODE_INPUT} mono label="Contract" value={contract} onChangeText={setContract} placeholder="e.g. currency" />
      {methodsLoading ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <ActivityIndicator size="small" color={colors.muted} />
          <Txt kind="note" tone="muted">Loading functions…</Txt>
        </View>
      ) : methods.length > 0 ? (
        <Choices label="Function" mono options={methods.map(({ name }) => name)} value={func} format={(name) => name} onChange={setFunc} />
      ) : (
        <>
          {methodsError && <Banner tone="warning">{methodsError}</Banner>}
          <Input {...CODE_INPUT} mono label="Function" value={func} onChangeText={setFunc} placeholder="e.g. transfer" />
        </>
      )}
      {args.length > 0 && (
        <Card title="Arguments">
          {args.map((arg) => (
            <Input
              {...CODE_INPUT}
              key={arg.id}
              mono
              label={`${arg.name} (${arg.type})`}
              value={arg.value}
              onChangeText={(value) => updateArg(arg.id, value)}
              placeholder={TYPED_INPUT_HINTS[arg.type] ?? `${arg.type} value`}
            />
          ))}
        </Card>
      )}
      <View style={{ gap: 7 }}>
        <Input label="Chi limit" value={chi} onChangeText={setChi} placeholder="Auto-estimate" keyboardType="number-pad" />
        <Txt kind="note" tone="muted">Leave it empty to estimate it. Of the chi you supply and do not use, half is charged.</Txt>
      </View>
    </Screen>
  );
}
