import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  ActivityIndicator,
  Modal,
  FlatList,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { normalizeXianRecipient } from "@xian-tech/client";
import { colors } from "../theme/colors";
import { ReviewActions } from "../components/ReviewActions";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Card } from "../components/Card";
import { TokenAvatar } from "../components/TokenAvatar";
import { AppDialog } from "../components/AppDialog";
import { chiToSupply, type ChiEstimate, type SendOutcome } from "../lib/rpc-client";
import { NATIVE_TOKEN_CONTRACT, nativeShortfallMessage, nativeSpendShortfall } from "../lib/native-fee";
import { useWallet } from "../lib/wallet-context";
import { useTransactionReview } from "../lib/transaction-review";
import { assetSubline, visibleAssetsForActiveNetwork } from "../lib/assets";
import { lightTap, successTap, errorTap } from "../lib/haptics";
import {
  formatRuntimeInput,
  isRecognizedXianRecipient,
  parseAmountInput,
  type RuntimeNumeric
} from "../lib/runtime-input";
import {
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionFailed,
  transactionSucceeded,
} from "../lib/transaction-notifications";
import type { RootStackScreenProps } from "../navigation/types";

interface ReviewedTransfer {
  call: { contract: string; function: "transfer"; kwargs: { to: string; amount: RuntimeNumeric } };
  tokenSymbol: string;
  estimate: ChiEstimate;
  chiRate: number | null;
}

type Step = { phase: "draft" } | { phase: "review" | "sending"; transfer: ReviewedTransfer };

export function SendScreen({ navigation, route }: RootStackScreenProps<"Send">) {
  const { state, rpc, refreshBalances, showToast, notifyActivityChanged } = useWallet();
  const [step, setStep] = useState<Step>({ phase: "draft" });
  const [selectedToken, setSelectedToken] = useState(route.params?.token ?? "currency");
  const [showTokenPicker, setShowTokenPicker] = useState(false);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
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
  const tokenSymbol = tokenAsset?.symbol ?? activeToken.slice(0, 6).toUpperCase();
  const tokenBal = state.assetBalances[activeToken] ?? "0";

  const handleMax = () => { lightTap(); setAmount(tokenBal && tokenBal !== "null" ? tokenBal : "0"); };

  const startReview = async (trimmedTo: string) => {
    const context = review.capture();
    const parsedAmount = parseAmountInput(amount);
    if (parsedAmount == null) { setError("Enter a valid amount."); return; }
    const call: ReviewedTransfer["call"] = {
      contract: activeToken,
      function: "transfer",
      kwargs: { to: trimmedTo, amount: parsedAmount }
    };
    setError(null); setEstimating(true);
    try {
      const [est, rate] = await Promise.all([
        rpc.estimateChi({ sender: state.publicKey!, ...call }),
        rpc.getChiRate(),
      ]);
      const shortfall = call.contract === NATIVE_TOKEN_CONTRACT
        ? nativeSpendShortfall({
            balance: state.assetBalances[NATIVE_TOKEN_CONTRACT],
            amount: formatRuntimeInput(parsedAmount),
            chi: est.supply,
            chiRate: rate,
          })
        : null;
      if (shortfall) { setError(nativeShortfallMessage(shortfall)); return; }
      if (!review.confirm(context)) return;
      lightTap();
      setStep({ phase: "review", transfer: { call, tokenSymbol, estimate: est, chiRate: rate } });
    } catch (e) { setError(e instanceof Error ? e.message : "Estimation failed"); }
    finally { setEstimating(false); }
  };

  const handleReview = async () => {
    if (/^xmi1:/i.test(to.trim())) {
      setError("Open Pay with private XIAN to use a one-time invoice.");
      return;
    }
    const trimmedTo = normalizeXianRecipient(to);
    setTo(trimmedTo);
    if (!trimmedTo) { setError("Recipient address is required."); return; }
    if (trimmedTo === state.publicKey) {
      setError("You can't send tokens to your own address.");
      return;
    }
    if (!isRecognizedXianRecipient(trimmedTo)) {
      setUnrecognizedRecipient(trimmedTo);
      return;
    }
    await startReview(trimmedTo);
  };

  const handleConfirmUnrecognizedRecipient = () => {
    const recipient = unrecognizedRecipient;
    setUnrecognizedRecipient(null);
    if (recipient) {
      void startReview(recipient);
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

  const truncHash = (h: string) => h.length > 20 ? `${h.slice(0, 10)}...${h.slice(-8)}` : h;

  // ── Contact picker modal ────────────────────────────────────
  const contactModal = (
    <Modal visible={showContacts} transparent animationType="slide">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Contacts</Text>
            <TouchableOpacity onPress={() => setShowContacts(false)}><Feather name="x" size={22} color={colors.fg} /></TouchableOpacity>
          </View>
          {state.contacts.length === 0 ? (
            <Text style={styles.emptyText}>No contacts saved yet.</Text>
          ) : (
            <FlatList
              data={state.contacts}
              keyExtractor={(c) => c.id}
              renderItem={({ item }) => (
                <TouchableOpacity style={styles.contactItem} onPress={() => { lightTap(); setTo(item.address); setShowContacts(false); }}>
                  <Text style={styles.contactName}>{item.name}</Text>
                  <Text style={styles.contactAddr}>{item.address.slice(0, 8)}...{item.address.slice(-6)}</Text>
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );

  const unrecognizedRecipientModal = (
    <AppDialog
      visible={unrecognizedRecipient != null}
      title="Confirm recipient"
      message="This recipient is not a standard Xian address or contract name. Send funds to it anyway?"
      onRequestClose={() => setUnrecognizedRecipient(null)}
      actions={[
        {
          title: "Cancel",
          variant: "secondary",
          onPress: () => setUnrecognizedRecipient(null),
        },
        {
          title: "Send Anyway",
          variant: "danger",
          onPress: handleConfirmUnrecognizedRecipient,
        },
      ]}
    >
      <Text style={styles.unrecognizedAddress} numberOfLines={3}>
        {unrecognizedRecipient}
      </Text>
    </AppDialog>
  );

  const tokenPickerModal = (
    <Modal visible={showTokenPicker} transparent animationType="slide">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Token</Text>
            <TouchableOpacity onPress={() => setShowTokenPicker(false)}><Feather name="x" size={22} color={colors.fg} /></TouchableOpacity>
          </View>
          <FlatList
            data={visibleTokens}
            keyExtractor={(a) => a.contract}
            renderItem={({ item }) => {
              const sym = item.symbol ?? item.contract.slice(0, 6);
              const isActive = item.contract === activeToken;
              return (
                <TouchableOpacity
                  style={[styles.tokenPickerItem, isActive && styles.tokenPickerActive]}
                  onPress={() => { lightTap(); setSelectedToken(item.contract); setShowTokenPicker(false); }}
                >
                  <TokenAvatar
                    contract={item.contract}
                    symbol={sym}
                    icon={item.icon}
                    tracked
                    size={32}
                    textSize={14}
                    backgroundColor={item.contract === "currency" ? colors.accentDim : colors.bg2}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.tokenPickerSym}>{sym}</Text>
                    <Text style={styles.tokenPickerName}>{assetSubline(item)}</Text>
                  </View>
                  {isActive && <Feather name="check" size={18} color={colors.accent} />}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );

  // ── Review ──────────────────────────────────────────────────
  if (step.phase === "review") {
    const { transfer } = step;
    const { call, estimate, chiRate } = transfer;
    const chiValue = formatChi(estimate.estimated, chiRate);
    const amountValue = `${formatRuntimeInput(call.kwargs.amount)} ${transfer.tokenSymbol}`;
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Card title="Transaction summary">
            <Row label="Contract" value={call.contract} mono />
            <Row label="Function" value={call.function} />
            <View style={styles.sectionLabelWrap}>
              <Text style={styles.sectionLabel}>Arguments</Text>
            </View>
            <Row label="to" value={truncHash(call.kwargs.to)} mono />
            <Row label="amount" value={amountValue} />
          </Card>

          <Card title="Transaction fee">
            <Row label="Chi" value={chiValue} />
          </Card>
        </ScrollView>
        <View style={styles.stickyBottom}>
          <ReviewActions review={review} send={() => handleSend(transfer)} edit={() => setStep({ phase: "draft" })} />
        </View>
      </View>
    );
  }

  if (step.phase === "sending") {
    return (<View style={[styles.container, styles.centered]}><ActivityIndicator size="large" color={colors.accent} /><Text style={styles.sendingText}>Sending...</Text></View>);
  }

  // ── Draft ───────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {contactModal}
      {unrecognizedRecipientModal}
      {tokenPickerModal}
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card title="Public transfer" subtitle="Send tokens to a public address.">
          {/* Token selector */}
          <TouchableOpacity style={styles.tokenSelector} onPress={() => { lightTap(); Keyboard.dismiss(); setShowTokenPicker(true); }}>
            <TokenAvatar
              contract={activeToken}
              symbol={tokenSymbol}
              icon={tokenAsset?.icon}
              tracked
              size={36}
              textSize={15}
              backgroundColor={activeToken === "currency" ? colors.accentDim : colors.bg2}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.tokenSelSym}>{tokenSymbol}</Text>
              <Text style={styles.tokenSelName}>{assetSubline({ contract: activeToken, name: tokenAsset?.name })}</Text>
            </View>
            <Feather name="chevron-down" size={18} color={colors.muted} />
          </TouchableOpacity>

          {activeToken === NATIVE_TOKEN_CONTRACT && <Button title="Pay with private XIAN" variant="secondary" onPress={() => {
            Keyboard.dismiss();
            navigation.navigate("PrivatePayments", { section: "send" });
          }} />}
          <View>
            <Text style={styles.fieldLabel}>Recipient</Text>
            <View style={styles.inputWithIcon}>
              <Input value={to} onChangeText={setTo} placeholder="Wallet address" autoCapitalize="none" autoCorrect={false} style={{ paddingRight: 44 }} />
              <TouchableOpacity style={styles.inlineIconBtn} onPress={() => { lightTap(); Keyboard.dismiss(); setShowContacts(true); }}>
                <Feather name="users" size={16} color={colors.muted} />
              </TouchableOpacity>
            </View>
          </View>

          <View>
            <Text style={styles.fieldLabel}>Amount</Text>
            <View style={styles.inputWithIcon}>
              <Input value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" style={{ paddingRight: 50 }} />
              <TouchableOpacity style={styles.inlineIconBtn} onPress={handleMax}>
                <Text style={styles.maxText}>MAX</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.available}>Available: {(() => { const n = Number(tokenBal); const f = 10 ** 8; return (Math.floor(n * f) / f).toLocaleString(undefined, { maximumFractionDigits: 8 }); })()} {tokenSymbol}</Text>
          </View>
        </Card>

        {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}
      </ScrollView>

      <View style={styles.stickyBottom}>
        <Button title="Advanced Transaction" variant="ghost" onPress={() => { lightTap(); navigation.navigate("AdvancedTx"); }} />
        <Button title={estimating ? "Estimating..." : "Review"} onPress={handleReview} loading={estimating} disabled={estimating} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, mono && styles.mono]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function formatChi(value: number | null, chiRate: number | null): string {
  if (value == null) return "Not provided";
  const formatted = value.toLocaleString();
  if (!chiRate) return formatted;
  return `${formatted} (~${(value / chiRate).toLocaleString(undefined, { maximumFractionDigits: 8 })} XIAN)`;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg0 },
  scroll: { padding: 16, gap: 16, paddingBottom: 120 },
  centered: { alignItems: "center", justifyContent: "center" },
  sendingText: { color: colors.muted, marginTop: 16, fontSize: 14 },
  stickyBottom: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, paddingBottom: 24, backgroundColor: colors.bg0, borderTopWidth: 1, borderTopColor: colors.line, gap: 8 },
  fieldLabel: { fontSize: 13, fontWeight: "500", color: colors.muted, marginBottom: 6 },
  inputWithIcon: { position: "relative" },
  inlineIconBtn: { position: "absolute", right: 10, top: 0, bottom: 0, justifyContent: "center", alignItems: "center", paddingHorizontal: 4 },
  maxText: { fontSize: 10, fontWeight: "700", color: colors.accent, letterSpacing: 0.5 },
  available: { fontSize: 12, color: colors.muted, marginTop: 4 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  detailLabel: { fontSize: 13, color: colors.muted },
  detailValue: { fontSize: 13, color: colors.fg, fontWeight: "500", maxWidth: "60%" },
  mono: { fontFamily: "monospace" },
  sectionLabelWrap: { paddingTop: 8 },
  sectionLabel: { color: colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  errorBanner: { backgroundColor: colors.dangerSoft, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.danger },
  errorText: { fontSize: 13, color: colors.danger },
  // Contact modal
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  modalContent: { backgroundColor: colors.bg1, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "50%", padding: 16 },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  modalTitle: { fontSize: 16, fontWeight: "700", color: colors.fg },
  unrecognizedAddress: { fontSize: 12, fontFamily: "monospace", color: colors.fg, backgroundColor: colors.bg2, borderRadius: 10, padding: 10 },
  emptyText: { color: colors.muted, textAlign: "center", paddingVertical: 24 },
  contactItem: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  contactName: { fontSize: 14, fontWeight: "500", color: colors.fg },
  contactAddr: { fontSize: 11, fontFamily: "monospace", color: colors.muted },
  // Token selector
  tokenSelector: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, backgroundColor: colors.bg2 },
  tokenSelSym: { fontSize: 14, fontWeight: "600", color: colors.fg },
  tokenSelName: { fontSize: 11, color: colors.muted },
  // Token picker modal items
  tokenPickerItem: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  tokenPickerActive: { backgroundColor: colors.accentSoft },
  tokenPickerSym: { fontSize: 14, fontWeight: "600", color: colors.fg },
  tokenPickerName: { fontSize: 11, color: colors.muted },
});
