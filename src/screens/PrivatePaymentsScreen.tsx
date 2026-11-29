import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScrollView, Text, View, StyleSheet } from "react-native";
import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import {
  parsePrivateXianAmount,
  type PrivatePaymentOperation,
  type PrivatePaymentReview,
  type PrivateWalletCommand,
} from "@xian-tech/client/matrict-product";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Card } from "../components/Card";
import { colors } from "../theme/colors";
import { createPrivatePayments } from "../lib/private-payments";
import { PrivateEngine } from "../private/PrivateEngine";
import type { PrivateEngineBridge } from "../private/bridge";
import { useWallet } from "../lib/wallet-context";

export function PrivatePaymentsScreen() {
  const { state } = useWallet();
  const engine = useRef<PrivateEngineBridge | null>(null);
  const attach = useCallback((bridge: PrivateEngineBridge | null) => {
    engine.current = bridge;
  }, []);
  const product = useMemo(
    () =>
      createPrivatePayments((req) => {
        if (!engine.current)
          throw Error("Local private wallet engine is starting. Try again.");
        return engine.current.execute(req);
      }),
    [state.publicKey, state.activeNetworkId, state.rpcUrl],
  );
  const [enabled, setEnabled] = useState(false),
    [exists, setExists] = useState(false),
    [editingPin, setEditingPin] = useState(false);
  const [pin, setPin] = useState(""),
    [secret, setSecret] = useState(""),
    [invoice, setInvoice] = useState("");
  const [amount, setAmount] = useState(""),
    [recipient, setRecipient] = useState(""),
    [chi, setChi] = useState("");
  const [op, setOp] = useState<PrivatePaymentOperation>("deposit"),
    [review, setReview] = useState<PrivatePaymentReview | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("Checking wallet…"),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    inFlight = useRef(false);
  useEffect(() => {
    const id = ++generation.current;
    setReview(null);
    setSecret("");
    setInvoice("");
    setEnabled(false);
    setExists(false);
    setPending(null);
    product
      .run({ action: "status" })
      .then((r) => {
        if (id !== generation.current) return;
        setEnabled(!!r.configured);
        setExists(!!r.exists);
        setPending(r.pendingHash ?? null);
        setMessage(
          r.configured ? "Private wallet ready." : "Private XIAN is disabled.",
        );
      })
      .catch((e) => {
        if (id === generation.current) setMessage(String(e.message));
      });
    return () => {
      generation.current++;
    };
  }, [product]);
  const takePassword = () => {
    const value = secret;
    setSecret("");
    return value;
  };
  async function command(input: PrivateWalletCommand) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const id = generation.current;
    try {
      const r = await product.run(input);
      if (id !== generation.current) return;
      if (r.configured !== undefined) {
        setEnabled(r.configured);
        setEditingPin(false);
      }
      if (r.exists !== undefined) setExists(r.exists);
      if (r.review) {
        setReview(r.review);
        setMessage("Review the destination and maximum fee.");
      } else if (r.receipt)
        setMessage(
          `${r.receipt.failed ? "Failed on chain" : r.receipt.finalized ? "Finalized" : "Submitted; confirmation pending"} · ${r.receipt.hash}`,
        );
      else if (r.invoice) {
        setInvoice(r.invoice);
        setMessage("Share this one-time invoice with one sender.");
      } else if (r.balance !== undefined)
        setMessage(
          `Finalized balance: ${String(r.balance)} atomic XIAN units at height ${r.height}.`,
        );
      else if (r.backup) {
        if (!(await Sharing.isAvailableAsync()))
          throw Error("File sharing is unavailable on this device");
        const file = new File(Paths.cache, "xian-private-wallet.json");
        file.write(r.backup);
        try {
          await Sharing.shareAsync(file.uri, { mimeType: "application/json" });
        } finally {
          file.delete();
        }
        setMessage("Encrypted backup exported.");
      } else
        setMessage(
          input.action === "create"
            ? "Private wallet created. Save its encrypted backup."
            : input.action.startsWith("restore")
              ? "Private wallet restored. Sync to check funds."
              : "Profile verified.",
        );
    } catch (e) {
      if (id === generation.current) {
        setReview(null);
        setMessage(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (input.action === "approve" || input.action === "resume") {
        try {
          const s = await product.run({ action: "status" });
          if (id === generation.current) setPending(s.pendingHash ?? null);
        } catch {
          if (id === generation.current) {
            setEnabled(false);
            setExists(false);
            setPending(null);
          }
        }
      }
      inFlight.current = false;
      if (id === generation.current) setBusy(false);
    }
  }
  const restore = async (offline = false) => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "application/json",
        copyToCacheDirectory: true,
      });
      if (picked.canceled) return;
      const file = await new File(picked.assets[0]!.uri).text(),
        password = takePassword();
      await command(
        offline
          ? { action: "restoreOffline", profile: pin, file, password }
          : { action: "restore", file, password },
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  const prepare = () => {
    try {
      if (!/^[1-9][0-9]*$/.test(chi))
        throw Error("Enter a positive maximum chi");
      void command({
        action: "prepare",
        password: takePassword(),
        intent: {
          op,
          amount: parsePrivateXianAmount(amount.trim(), 8, op === "allowance"),
          recipient: recipient.trim(),
          chi: Number(chi),
        },
      });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <PrivateEngine attach={attach} />
      <Text accessibilityLiveRegion="polite" selectable style={styles.text}>
        {message}
      </Text>
      {enabled && (
        <Button
          title="Validating node profile"
          variant="ghost"
          onPress={() => setEditingPin(!editingPin)}
        />
      )}
      {(!enabled || editingPin) && (
        <Card title="Validating node profile">
          <Text style={styles.text}>
            Import the profile from a trusted operator. This node supplies
            finalized pool history.
          </Text>
          <Input
            label="Trusted network profile JSON"
            accessibilityLabel="Trusted network profile JSON"
            value={pin}
            onChangeText={setPin}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
          />
          {!exists && (
            <>
              <Input
                label="Offline recovery password"
                accessibilityLabel="Offline recovery password"
                value={secret}
                onChangeText={setSecret}
                secureTextEntry
              />
              <Button
                title="Restore offline with this profile"
                variant="secondary"
                disabled={busy}
                onPress={() => void restore(true)}
              />
            </>
          )}
          <Button
            title="Verify and enable"
            disabled={busy}
            onPress={() => void command({ action: "configure", file: pin })}
          />
        </Card>
      )}
      {enabled && (
        <Card title="Private wallet">
          <Input
            label="Private wallet password"
            accessibilityLabel="Private wallet password"
            value={secret}
            onChangeText={setSecret}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          {!exists ? (
            <>
              <Button
                title="Create private wallet"
                disabled={busy}
                onPress={() =>
                  void command({ action: "create", password: takePassword() })
                }
              />
              <Button
                title="Restore encrypted backup"
                variant="secondary"
                disabled={busy}
                onPress={() => void restore()}
              />
            </>
          ) : (
            <>
              <Button
                title="Check finalized balance"
                variant="secondary"
                disabled={busy}
                onPress={() =>
                  void command({ action: "balance", password: takePassword() })
                }
              />
              <Button
                title="New one-time invoice"
                variant="secondary"
                disabled={busy}
                onPress={() =>
                  void command({ action: "invoice", password: takePassword() })
                }
              />
              {!!invoice && (
                <>
                  <Text selectable numberOfLines={3} style={styles.text}>
                    {invoice}
                  </Text>
                  <Button
                    title="Copy full invoice"
                    variant="ghost"
                    onPress={() => void Clipboard.setStringAsync(invoice)}
                  />
                </>
              )}
              <Button
                title="Save encrypted backup"
                variant="secondary"
                disabled={busy}
                onPress={() => void command({ action: "export" })}
              />
            </>
          )}
        </Card>
      )}
      {enabled && !!pending && (
        <Card title="Approved transaction">
          <Text style={styles.text} selectable>
            {pending}
          </Text>
          <Button
            title="Check or resubmit approved transaction"
            disabled={busy}
            onPress={() => void command({ action: "resume" })}
          />
        </Card>
      )}
      {enabled && exists && !pending && !review && (
        <Card title="Payment">
          {(op === "deposit" || op === "allowance") && (
            <Text style={styles.text}>
              Before depositing, set a public allowance for that exact amount
              and wait for its receipt. Enter zero to revoke unused allowance.
            </Text>
          )}
          <View style={styles.actions}>
            {(["allowance", "deposit", "transfer", "withdraw"] as const).map(
              (kind) => (
                <Button
                  key={kind}
                  title={
                    {
                      allowance: "Set deposit allowance",
                      deposit: "Deposit",
                      transfer: "Pay",
                      withdraw: "Withdraw",
                    }[kind]
                  }
                  variant={kind === op ? "primary" : "secondary"}
                  disabled={busy}
                  onPress={() => {
                    setOp(kind);
                    setRecipient("");
                  }}
                />
              ),
            )}
          </View>
          <Input
            label="Amount in XIAN"
            accessibilityLabel="Amount in XIAN"
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
          />
          {op !== "allowance" && (
            <Input
              label={
                op === "withdraw"
                  ? "Public XIAN account"
                  : op === "deposit"
                    ? "Private invoice (optional for self-deposit)"
                    : "Recipient’s private invoice"
              }
              accessibilityLabel={
                op === "withdraw"
                  ? "Public XIAN account"
                  : op === "deposit"
                    ? "Private invoice (optional for self-deposit)"
                    : "Recipient’s private invoice"
              }
              value={recipient}
              onChangeText={setRecipient}
              style={styles.recipient}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
            />
          )}
          {(op === "transfer" || op === "deposit") && (
            <Button
              title="Paste private invoice"
              variant="ghost"
              disabled={busy}
              onPress={() =>
                void Clipboard.getStringAsync().then(setRecipient).catch(() =>
                  setMessage("Could not paste the private invoice."),
                )
              }
            />
          )}
          <Input
            label="Maximum fee budget in chi"
            accessibilityLabel="Maximum fee budget in chi"
            value={chi}
            onChangeText={setChi}
            keyboardType="number-pad"
          />
          <Button title="Review payment" disabled={busy} onPress={prepare} />
        </Card>
      )}
      {review && (
        <Card title="Review payment">
          <Text selectable style={styles.text}>
            {[
              `Action: ${review.op}`,
              `Amount: ${review.amount} atomic XIAN units`,
              ...(review.recipient.startsWith("xmi1:")
                ? []
                : [`Destination: ${review.recipient || "Your private wallet"}`]),
              `Fee payer: ${review.sender}`,
              `Maximum chi: ${review.chi}`,
              `Chain: ${review.scope.chain_id}`,
              `Pool: ${review.scope.pool_id}`,
              `Finalized source height: ${review.height}`,
            ].join("\n")}
          </Text>
          {review.recipient.startsWith("xmi1:") && (
            <>
              <Text style={styles.text}>Destination invoice</Text>
              <ScrollView style={styles.invoiceReview} nestedScrollEnabled>
                <Text selectable style={styles.text}>{review.recipient}</Text>
              </ScrollView>
            </>
          )}
          <Button
            title="Confirm and submit"
            disabled={busy}
            onPress={() => {
              setReview(null);
              void command({ action: "approve", id: review.id });
            }}
          />
          <Button
            title="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={() => {
              setReview(null);
              void command({ action: "cancel" });
            }}
          />
        </Card>
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg0 },
  content: { padding: 16, gap: 12 },
  text: { color: colors.fg },
  recipient: { maxHeight: 100 },
  invoiceReview: { maxHeight: 96 },
  actions: { flexDirection: "row", gap: 5, flexWrap: "wrap" },
});
