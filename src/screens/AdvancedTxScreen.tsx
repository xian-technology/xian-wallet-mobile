import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import { encodeRuntime } from "@xian-tech/client";
import { Feather } from "@expo/vector-icons";
import { colors } from "../theme/colors";
import { ReviewActions } from "../components/ReviewActions";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Card } from "../components/Card";
import { UnusedChiBanner } from "../components/UnusedChiBanner";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../lib/rpc-client";
import { formatChiWithXian } from "../lib/unused-chi";
import { useWallet } from "../lib/wallet-context";
import { useTransactionReview } from "../lib/transaction-review";
import { lightTap, successTap, errorTap } from "../lib/haptics";
import { parsePositiveIntegerInput, parseTypedInput } from "../lib/runtime-input";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded,
} from "../lib/transaction-notifications";
import type { RootStackScreenProps } from "../navigation/types";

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
    kw[a.name] = parseTypedInput(a.value, a.type);
  }
  return kw;
}

export function AdvancedTxScreen({ navigation }: RootStackScreenProps<"AdvancedTx">) {
  const { state, rpc, refreshBalances, showToast, notifyActivityChanged } = useWallet();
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
      } catch (e) {
        if (gen !== methodsGen.current) return;
        setMethods([]);
        setMethodsError(e instanceof Error ? e.message : "Failed to load contract functions");
      } finally {
        if (gen === methodsGen.current) setMethodsLoading(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [contract, state.rpcUrl, rpc]);

  // Update args when function changes
  useEffect(() => {
    const m = methods.find((method) => method.name === func);
    if (m) {
      setArgs(m.arguments.map((a) => ({ id: a.name, name: a.name, value: "", type: a.type || "str", fixed: true })));
    }
  }, [func, methods]);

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

  if (step.phase === "review") {
    const { transaction } = step;
    const { call, chi: supplied, manualEstimate } = transaction;
    const kwEntries = Object.entries(call.kwargs);
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Card title="Transaction summary">
            <Row label="Contract" value={call.contract} mono />
            <Row label="Function" value={call.function} />
            <View style={styles.sectionLabelWrap}>
              <Text style={styles.sectionLabel}>Arguments</Text>
            </View>
            {kwEntries.length > 0
              ? kwEntries.map(([k, v]) => <Row key={k} label={k} value={v && typeof v === "object" ? encodeRuntime(v, "xian_vm_v2") : String(v)} mono />)
              : <Text style={styles.emptyRow}>No arguments</Text>}
          </Card>

          <Card title="Transaction fee">
            <Row label="Chi limit" value={formatChiWithXian(supplied, chiRate)} />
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
        </ScrollView>
        <View style={styles.stickyBottom}>
          <ReviewActions review={review} send={() => handleSend(transaction)} edit={() => setStep({ phase: "draft" })} />
        </View>
      </View>
    );
  }

  if (step.phase === "sending") {
    return (<View style={[styles.container, styles.centered]}><ActivityIndicator size="large" color={colors.accent} /><Text style={styles.sendingText}>Sending...</Text></View>);
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card title="Contract Call">
          <Input label="Contract" value={contract} onChangeText={setContract} placeholder="e.g. currency" autoCapitalize="none" />

          {/* Function selector */}
          <View>
            <Text style={styles.fieldLabel}>Function</Text>
            {methodsLoading ? (
              <View style={styles.methodsLoading}><ActivityIndicator size="small" color={colors.accent} /><Text style={styles.loadingText}>Loading functions...</Text></View>
            ) : methods.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.methodScroll}>
                {methods.map((m) => (
                  <TouchableOpacity key={m.name} style={[styles.methodChip, func === m.name && styles.methodChipActive]} onPress={() => { lightTap(); setFunc(m.name); }}>
                    <Text style={[styles.methodChipText, func === m.name && styles.methodChipTextActive]}>{m.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : (
              <>
                {methodsError && (
                  <View style={styles.inlineHint}>
                    <Feather name="alert-circle" size={12} color={colors.warning} />
                    <Text style={styles.inlineHintText}>{methodsError}. Enter the function name manually below.</Text>
                  </View>
                )}
                <Input value={func} onChangeText={setFunc} placeholder="e.g. transfer" autoCapitalize="none" />
              </>
            )}
          </View>
        </Card>

        {/* Arguments */}
        {args.length > 0 && (
          <Card title="Arguments">
            {args.map((arg) => (
              <Input key={arg.id} label={`${arg.name} (${arg.type})`} value={arg.value} onChangeText={(v) => updateArg(arg.id, v)} placeholder={`${arg.type} value`} autoCapitalize="none" />
            ))}
          </Card>
        )}

        <Card title="Chi" subtitle="Leave empty to estimate automatically. Chi you supply but leave unused is half charged.">
          <Input value={chi} onChangeText={setChi} placeholder="Auto-estimate" keyboardType="number-pad" />
        </Card>

        {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}
      </ScrollView>

      <View style={styles.stickyBottom}>
        <Button title={estimating ? "Estimating..." : "Review Transaction"} onPress={handleReview} loading={estimating} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (<View style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={[styles.detailValue, mono && styles.mono]} numberOfLines={1}>{value}</Text></View>);
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg0 },
  centered: { alignItems: "center", justifyContent: "center" },
  scroll: { padding: 16, gap: 16, paddingBottom: 120 },
  stickyBottom: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, paddingBottom: 24, backgroundColor: colors.bg0, borderTopWidth: 1, borderTopColor: colors.line, gap: 8 },
  sendingText: { color: colors.muted, marginTop: 16, fontSize: 14 },
  fieldLabel: { fontSize: 13, fontWeight: "500", color: colors.muted, marginBottom: 6 },
  methodsLoading: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8 },
  loadingText: { fontSize: 13, color: colors.muted },
  methodScroll: { marginBottom: 4 },
  methodChip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.bg2, marginRight: 6 },
  methodChipActive: { backgroundColor: colors.accentSoft },
  methodChipText: { fontSize: 13, color: colors.muted, fontWeight: "500" },
  methodChipTextActive: { color: colors.accent },
  inlineHint: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8, paddingHorizontal: 4 },
  inlineHintText: { fontSize: 11, color: colors.warning, flex: 1 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  detailLabel: { fontSize: 13, color: colors.muted },
  detailValue: { fontSize: 13, color: colors.fg, fontWeight: "500", maxWidth: "60%" },
  mono: { fontFamily: "monospace" },
  sectionLabelWrap: { paddingTop: 8 },
  sectionLabel: { color: colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  emptyRow: { color: colors.muted, fontSize: 13, paddingVertical: 6 },
  errorBanner: { backgroundColor: colors.dangerSoft, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.danger },
  errorText: { fontSize: 13, color: colors.danger },
});
