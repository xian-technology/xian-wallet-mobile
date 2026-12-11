import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { pickPrivateFile, sharePrivateFile } from "../lib/private-files";
import * as Clipboard from "expo-clipboard";
import {
  formatPrivateXianAmount,
  parsePrivateXianAmount,
  privateXianInvoiceFingerprint,
  PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES,
  readPrivateXianInvoice,
  type PrivatePaymentOperation,
  type PrivatePaymentReview,
  type PrivatePaymentReceipt,
  type PrivatePaymentScope,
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
import { activityNetworkKey, finalizeLocalActivityTx } from "../lib/local-activity";
import type { RootStackScreenProps, PrivateSection } from "../navigation/types";

const operationTitle: Record<PrivatePaymentOperation, string> = {
  allowance: "Deposit allowance",
  deposit: "Deposit",
  transfer: "Private payment",
  withdraw: "Withdrawal",
};
const visibility: Record<PrivatePaymentOperation, string> = {
  allowance:
    "The public allowance authorizes the pool to take this exact amount. Enter zero to revoke it.",
  deposit: "Your public account and deposit amount appear on chain.",
  transfer:
    "Your fee payer and transaction timing are public. The payment amount and recipient are shielded.",
  withdraw: "The withdrawal amount and destination account appear on chain.",
};
function PaymentReview({ review }: { review: PrivatePaymentReview }) {
  const [expanded, setExpanded] = useState(false);
  const isInvoice = review.recipient.startsWith("xmi1:");
  return (
    <>
      <Text style={styles.total}>
        {formatPrivateXianAmount(review.amount)} XIAN
      </Text>
      <Text style={styles.body}>
        {visibility[review.op]} The fee includes execution and half of any
        unused chi, rounded down.
      </Text>
      <Text selectable style={styles.body}>
        {[
          `Destination · ${isInvoice ? review.recipient.slice(0, 17) + "…" + review.recipient.slice(-12) : review.recipient || "Your private wallet"}`,
          `Public fee payer · ${review.sender}`,
          `Maximum fee · ${review.chi} chi`,
          `Network · ${review.scope.chain_id}`,
          `Pool · ${review.scope.pool_id}`,
          `Finalized height · ${review.height}`,
        ].join("\n")}
      </Text>
      {isInvoice && (
        <>
          <Text style={styles.body}>Invoice fingerprint · SHA-256</Text>
          <Text selectable style={styles.hash}>
            {privateXianInvoiceFingerprint(review.recipient)}
          </Text>
        </>
      )}
      {isInvoice && (
        <Button
          title={expanded ? "Hide full invoice" : "Inspect full invoice"}
          variant="secondary"
          onPress={() => setExpanded(!expanded)}
        />
      )}
      {isInvoice && expanded && (
        <ScrollView nestedScrollEnabled style={styles.invoiceReview}>
          <Text selectable style={styles.body}>
            {review.recipient}
          </Text>
        </ScrollView>
      )}
    </>
  );
}
export function PrivatePaymentsScreen({
  route,
}: Partial<Pick<RootStackScreenProps<"PrivatePayments">, "route">> = {}) {
  const { state, notifyActivityChanged } = useWallet();
  const chain = state.networkPresets?.find(
    (p) => p.id === state.activeNetworkId,
  )?.chainId;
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
    [
      state.publicKey,
      state.activeNetworkId,
      state.rpcUrl,
      state.unlocked,
      chain,
    ],
  );
  const [section, setSection] = useState<PrivateSection>(
    route?.params?.section ?? "manage",
  );
  const [checked, setChecked] = useState(false);
  const [enabled, setEnabled] = useState(false),
    [exists, setExists] = useState(false);
  const [editingPin, setEditingPin] = useState(false),
    [pin, setPin] = useState("");
  const [secret, setSecret] = useState(""),
    [invoice, setInvoice] = useState("");
  const [amount, setAmount] = useState(""),
    [recipient, setRecipient] = useState(""),
    [chi, setChi] = useState("");
  const [move, setMove] = useState<Exclude<
    PrivatePaymentOperation,
    "transfer"
  > | null>(null);
  const op = section === "send" ? "transfer" : move;
  const [review, setReview] = useState<PrivatePaymentReview | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [scope, setScope] = useState<PrivatePaymentScope | undefined>();
  const [receipt, setReceipt] = useState<PrivatePaymentReceipt | null>(null);
  const [balance, setBalance] = useState<{
    amount: string;
    height: string;
  } | null>(null);
  const [message, setMessage] = useState(""),
    [progress, setProgress] = useState("");
  const generation = useRef(0),
    inFlight = useRef(false);
  const page = useRef<ScrollView>(null);

  useLayoutEffect(() => {
    product.activate();
    const id = ++generation.current;
    setReview(null);
    setSecret("");
    setInvoice("");
    setRecipient("");
    setAmount("");
    setChi("");
    setChecked(false); setEnabled(false);
    setExists(false);
    setEditingPin(false);
    setScope(undefined);
    setPin("");
    setPending(null);
    setReceipt(null);
    setBalance(null);
    setMove(null);
    setProgress("Checking private wallet…");
    setMessage("");
    product
      .run({ action: "status" })
      .then((r) => {
        if (id !== generation.current) return;
        setChecked(true); setEnabled(!!r.configured);
        setExists(!!r.exists);
        setScope(r.scope);
        setPending(r.pendingHash ?? null);
      })
      .catch((e) => {
        if (id === generation.current) setMessage(e.message);
      })
      .finally(() => {
        if (id === generation.current) setProgress("");
      });
    return () => {
      product.dispose();
      ++generation.current;
    };
  }, [product]);
  const takePassword = () => {
    const value = secret;
    setSecret("");
    return value;
  };
  const top = () => page.current?.scrollTo({ y: 0, animated: false });
  async function perform(
    label: string,
    work: (current: () => boolean) => Promise<void>,
  ) {
    if (inFlight.current) return;
    const id = generation.current;
    const current = () =>
      id === generation.current &&
      (!state.sessionExpiresAt || Date.now() < state.sessionExpiresAt);
    inFlight.current = true;
    setMessage("");
    setProgress(label);
    top();
    try {
      if (current()) await work(current);
    } catch (e) {
      if (current()) setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      if (current()) setProgress("");
    }
  }
  async function execute(input: PrivateWalletCommand, current: () => boolean) {
    if (!current()) return;
    try {
      const r = await product.run(input);
      if (!current()) return;
      if (r.configured !== undefined) {
        const profile = r.scope ?? (await product.run({ action: "status" })).scope;
        if (!current()) return;
        setEnabled(r.configured);
        setScope(profile);
        setEditingPin(false);
        setPin("");
        setInvoice("");
        setRecipient("");
        setAmount("");
        setChi("");
        setSecret("");
        setReceipt(null);
        setBalance(null);
        setMove(null);
      }
      if (r.exists !== undefined) setExists(r.exists);
      if (r.review) setReview(r.review);
      if (r.receipt) {
        setReceipt(r.receipt);
        setBalance(null);
        if (input.action === "approve" && review) {
          const allowance = review.op === "allowance";
          // Persist only public receipt metadata. Private amounts, invoices and note records stay out of activity.
          notifyActivityChanged({
            txHash: r.receipt.hash,
            sender: review.sender,
            contract: allowance ? "currency" : review.scope.pool,
            function: allowance
              ? "approve"
              : review.op === "transfer"
                ? "pay"
                : review.op,
            kwargs: allowance
              ? {
                  to: review.scope.pool,
                  amount: formatPrivateXianAmount(review.amount),
                }
              : {},
            admission: "unknown",
            finalized: r.receipt.finalized,
            executionFailed: !!r.receipt.failed,
          });
          if (
            allowance &&
            review.amount !== "0" &&
            r.receipt.finalized &&
            !r.receipt.failed
          ) {
            setMove("deposit");
            setMessage(
              "Allowance finalized. Review the deposit to move your XIAN.",
            );
          }
        } else {
          if (r.receipt.finalized) {
            await finalizeLocalActivityTx(activityNetworkKey(state), r.receipt.hash, !r.receipt.failed)
              .catch(() => undefined);
          }
          if (current()) notifyActivityChanged();
        }
      }
      if (r.invoice) setInvoice(r.invoice);
      if (r.balance !== undefined)
        setBalance({
          amount: formatPrivateXianAmount(String(r.balance)),
          height: String(r.height),
        });
      if (r.backup) {
        await sharePrivateFile(
          "xian-private-wallet.json",
          r.backup,
          "application/json",
          current,
        );
      }
      if (
        current() &&
        (input.action === "create" || input.action.startsWith("restore"))
      )
        setMessage(
          "Private wallet ready. Save its encrypted backup and check your finalized balance.",
        );
    } finally {
      if (input.action === "approve" || input.action === "resume") {
        try {
          const s = await product.run({ action: "status" });
          if (current()) setPending(s.pendingHash ?? null);
        } catch {
          if (current()) {
            setEnabled(false);
            setExists(false);
            setPending(null);
          }
        }
      }
    }
  }
  const run = (label: string, input: PrivateWalletCommand) =>
    void perform(label, (current) => execute(input, current));
  function restore(offline = false) {
    const password = takePassword();
    void perform("Opening encrypted backup…", async (current) => {
      const file = await pickPrivateFile("application/json", current);
      if (file == null) return;
      await execute(
        offline
          ? { action: "restoreOffline", profile: pin, file, password }
          : { action: "restore", file, password },
        current,
      );
    });
  }
  function importInvoice(fromFile: boolean) {
    void perform("Reading one-time invoice…", async (current) => {
      let text: string;
      if (fromFile) {
        const picked = await pickPrivateFile(
          "*/*",
          current,
          PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES,
        );
        if (picked == null) return;
        text = picked;
      } else text = await Clipboard.getStringAsync();
      if (current()) {
        setRecipient(readPrivateXianInvoice(text));
        setMessage("Complete one-time invoice loaded.");
      }
    });
  }
  function checkAllowance() {
    void perform("Checking the exact public allowance…", async (current) => {
      const expected = parsePrivateXianAmount(amount.trim());
      const verified = await product.depositAllowance();
      if (!current()) return;
      if (expected !== verified)
        throw Error(
          "The current public allowance must equal the deposit. Review the exact allowance first.",
        );
      setMove("deposit");
      setRecipient("");
      setSecret("");
      setMessage("Exact allowance verified. Review the deposit.");
    });
  }
  function prepare(estimate = false) {
    try {
      if (!op) return;
      if (
        !estimate &&
        (!/^[1-9][0-9]*$/.test(chi) || !Number.isSafeInteger(Number(chi)))
      )
        throw Error("Enter a positive maximum fee in chi.");
      const destination =
        op === "withdraw"
          ? recipient.trim()
          : recipient
            ? readPrivateXianInvoice(recipient)
            : "";
      if (op === "transfer" && !destination)
        throw Error("Enter the recipient’s one-time invoice.");
      const units = parsePrivateXianAmount(
        amount.trim(),
        8,
        op === "allowance",
      );
      run(
        op === "allowance"
          ? "Preparing exact public allowance…"
          : "Checking finalized notes and preparing on this device…",
        {
          action: "prepare",
          password: takePassword(),
          intent: {
            op,
            amount: units,
            recipient: destination,
            chi: estimate ? "estimate" : Number(chi),
          },
        },
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      top();
    }
  }
  function switchSection(next: PrivateSection) {
    if (inFlight.current || review) return;
    setSection(next);
    setMove(null);
    setSecret("");
    setInvoice("");
    setRecipient("");
    setAmount("");
    setChi("");
    setMessage("");
    setEditingPin(false);
    top();
  }
  const busy = !!progress;
  const password = (
    <Input
      label="Private wallet password"
      accessibilityLabel="Private wallet password"
      value={secret}
      onChangeText={setSecret}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
    />
  );
  return (
    <ScrollView
      ref={page}
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <PrivateEngine attach={attach} />
      <Text style={styles.network}>
        {state.activeNetworkName ?? state.activeNetworkId} · Native XIAN
      </Text>
      <View style={styles.tabs}>
        {(["send", "receive", "manage"] as const).map((s) => (
          <TouchableOpacity
            key={s}
            accessibilityRole="tab"
            accessibilityState={{
              selected: s === section,
              disabled: busy || !!review,
            }}
            disabled={busy || !!review}
            style={[styles.tab, section === s && styles.selected]}
            onPress={() => switchSection(s)}
          >
            <Text
              style={[styles.tabLabel, section === s && styles.selectedLabel]}
            >
              {s === "send" ? "Send" : s === "receive" ? "Receive" : "Manage"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {!!progress && (
        <View style={styles.progress}>
          <ActivityIndicator color={colors.accent} />
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {progress}
          </Text>
        </View>
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" selectable style={styles.body}>
          {message}
        </Text>
      )}
      {checked && (!enabled || editingPin) && !review && (
        <Card title="Validating node profile">
          <Text style={styles.body}>
            Private XIAN requires a trusted network profile. Your chosen
            validating node supplies the finalized pool history.
          </Text>
          {editingPin && scope && (
            <Text
              selectable
              style={styles.hash}
            >{`Network · ${scope.chain_id}\nPool · ${scope.pool_id}\nValidating node · ${state.rpcUrl}`}</Text>
          )}
          <Input
            label="Trusted network profile JSON"
            accessibilityLabel="Trusted network profile JSON"
            value={pin}
            onChangeText={setPin}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
          />
          {editingPin && (
            <Button
              title="Cancel profile change"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setEditingPin(false);
                setPin("");
              }}
            />
          )}
          <Button
            title="Verify and enable"
            disabled={busy}
            onPress={() =>
              run("Verifying network and pool…", {
                action: "configure",
                file: pin,
              })
            }
          />
          {!exists && (
            <>
              {password}
              <Button
                title="Restore offline with this profile"
                variant="secondary"
                disabled={busy}
                onPress={() => restore(true)}
              />
            </>
          )}
        </Card>
      )}
      {enabled && !editingPin && !exists && (
        <Card title="Set up private XIAN">
          <Text style={styles.body}>
            Choose a unique password of at least 12 characters for a new wallet.
            To restore a backup, enter its original password.
          </Text>
          {password}
          <Button
            title="Create private wallet"
            disabled={busy}
            onPress={() =>
              run("Creating private wallet…", {
                action: "create",
                password: takePassword(),
              })
            }
          />
          <Button
            title="Restore encrypted backup"
            variant="secondary"
            disabled={busy}
            onPress={() => restore()}
          />
        </Card>
      )}
      {enabled && !!pending && (
        <Card title="Pending transaction">
          <Text style={styles.body}>
            Check the receipt or resubmit the same approved bytes before
            starting another payment.
          </Text>
          <Text selectable style={styles.hash}>
            {pending}
          </Text>
          <Button
            title="Check or resubmit approved transaction"
            disabled={busy}
            onPress={() =>
              run("Checking the approved transaction…", { action: "resume" })
            }
          />
        </Card>
      )}
      {review ? (
        <Card title={`Review · ${operationTitle[review.op]}`}>
          <PaymentReview review={review} />
          <Button
            title="Confirm and submit"
            disabled={busy}
            onPress={() => {
              setReview(null);
              run("Submitting and waiting for the transaction receipt…", {
                action: "approve",
                id: review.id,
              });
            }}
          />
          <Button
            title="Cancel"
            disabled={busy}
            variant="secondary"
            onPress={() => {
              setReview(null);
              run("Canceling review…", { action: "cancel" });
            }}
          />
        </Card>
      ) : (
        enabled &&
        !editingPin &&
        exists && (
          <>
            {section === "receive" && (
              <Card title="Receive private XIAN">
                <Text style={styles.body}>
                  Create a one-time invoice for one sender. Share the complete
                  file or copy the invoice.
                </Text>
                {password}
                <Button
                  title="New one-time invoice"
                  disabled={busy}
                  onPress={() =>
                    run("Creating one-time invoice…", {
                      action: "invoice",
                      password: takePassword(),
                    })
                  }
                />
                {!!invoice && (
                  <>
                    <Text selectable style={styles.hash}>
                      {invoice.slice(0, 17)}…{invoice.slice(-12)}
                    </Text>
                    <Text style={styles.body}>
                      Invoice fingerprint · SHA-256
                    </Text>
                    <Text selectable style={styles.hash}>
                      {privateXianInvoiceFingerprint(invoice)}
                    </Text>
                    <Button
                      title="Share invoice file"
                      disabled={busy}
                      onPress={() =>
                        void perform("Sharing invoice…", (current) =>
                          sharePrivateFile(
                            "xian-private-invoice.xmi",
                            invoice,
                            "application/octet-stream",
                            current,
                          ),
                        )
                      }
                    />
                    <Button
                      title="Copy full invoice"
                      disabled={busy}
                      variant="secondary"
                      onPress={() =>
                        void perform("Copying invoice…", async (current) => {
                          await Clipboard.setStringAsync(invoice);
                          if (current()) setMessage("Complete invoice copied.");
                        })
                      }
                    />
                  </>
                )}
              </Card>
            )}
            {section === "manage" && !move && (
              <>
                <Card title="Private balance">
                  <Text style={styles.total}>
                    {balance ? `${balance.amount} XIAN` : "Check balance"}
                  </Text>
                  <Text style={styles.body}>
                    {balance
                      ? `Finalized at height ${balance.height}`
                      : "Scan finalized notes on your selected network."}
                  </Text>
                  {password}
                  <Button
                    title="Check finalized balance"
                    disabled={busy}
                    onPress={() =>
                      run("Scanning finalized notes…", {
                        action: "balance",
                        password: takePassword(),
                      })
                    }
                  />
                </Card>
                <Card title="Move XIAN">
                  <Text style={styles.body}>
                    Deposits and withdrawals connect your public and private
                    balances.
                  </Text>
                  <Button
                    title="Deposit XIAN"
                    disabled={busy || !!pending}
                    onPress={() => {
                      setMove("allowance");
                      setRecipient("");
                      top();
                    }}
                  />
                  <Button
                    title="Withdraw XIAN"
                    disabled={busy || !!pending}
                    variant="secondary"
                    onPress={() => {
                      setMove("withdraw");
                      setRecipient("");
                      top();
                    }}
                  />
                </Card>
                <Card title="Backup and recovery">
                  <Text style={styles.body}>
                    Keep the encrypted private wallet file and its password to
                    recover your notes on this network.
                  </Text>
                  <Button
                    title="Save encrypted backup"
                    variant="secondary"
                    disabled={busy}
                    onPress={() =>
                      run("Exporting encrypted backup…", { action: "export" })
                    }
                  />
                  <Button
                    title="Validating node profile"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => {
                      setEditingPin(!editingPin);
                      top();
                    }}
                  />
                </Card>
              </>
            )}
            {!pending && op && section !== "receive" && (
              <Card
                title={
                  op === "transfer"
                    ? "Pay with private XIAN"
                    : operationTitle[op]
                }
              >
                <Text style={styles.body}>{visibility[op]}</Text>
                {(op === "deposit" || op === "allowance") && (
                  <>
                    <Text style={styles.body}>
                      First approve the exact amount, then review the deposit
                      separately.
                    </Text>
                    <Button
                      title={
                        op === "allowance"
                          ? "Use existing exact allowance"
                          : "Set deposit allowance"
                      }
                      variant="secondary"
                      disabled={busy}
                      onPress={() => {
                        if (op === "allowance") {
                          checkAllowance();
                          return;
                        }
                        setMove("allowance");
                        setRecipient("");
                        setSecret("");
                      }}
                    />
                  </>
                )}
                <Input
                  label="Amount in XIAN"
                  accessibilityLabel="Amount in XIAN"
                  value={amount}
                  editable={!busy && op !== "deposit"}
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
                    editable={!busy}
                    onChangeText={setRecipient}
                    style={styles.recipient}
                    multiline
                    maxLength={PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                )}
                {(op === "transfer" || op === "deposit") && (
                  <>
                    <Button
                      title="Open invoice file"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => importInvoice(true)}
                    />
                    <Button
                      title="Paste private invoice"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => importInvoice(false)}
                    />
                  </>
                )}
                {op !== "allowance" && password}
                <Input
                  placeholder={
                    op === "deposit"
                      ? "e.g. 5600"
                      : op === "allowance"
                        ? ""
                        : "e.g. 44000"
                  }
                  label="Maximum fee budget in chi"
                  accessibilityLabel="Maximum fee budget in chi"
                  value={chi}
                  onChangeText={setChi}
                  keyboardType="number-pad"
                />
                <Button
                  title="Review payment"
                  disabled={busy}
                  onPress={() => prepare()}
                />
                {op === "allowance" ? (
                  <>
                    <Text style={styles.body}>
                      For an estimate, share this public allowance and fee payer
                      with your validating node before signing. A manual budget
                      keeps the draft on this device.
                    </Text>
                    <Button
                      title="Estimate with validating node"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => prepare(true)}
                    />
                  </>
                ) : (
                  <Text style={styles.body}>
                    Keep the prepared transaction on this device until you
                    confirm. The sample fee budget is from a test network.
                    Network costs can change.
                  </Text>
                )}
                {section === "manage" && (
                  <Button
                    title="Back to balance"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => switchSection("manage")}
                  />
                )}
              </Card>
            )}
          </>
        )
      )}
      {receipt && !review && (
        <Card title="Latest receipt">
          <Text style={styles.body}>
            {receipt.failed
              ? "Failed on chain"
              : receipt.finalized
                ? "Finalized"
                : "Confirmation pending"}
          </Text>
          <Text selectable style={styles.hash}>
            {receipt.hash}
          </Text>
        </Card>
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg0 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  body: { color: colors.fg, fontSize: 14, lineHeight: 21 },
  hash: { color: colors.fg, fontFamily: "monospace", fontSize: 13 },
  total: { color: colors.fg, fontSize: 28, fontWeight: "700" },
  network: { color: colors.fg, fontSize: 13 },
  recipient: { maxHeight: 90 },
  invoiceReview: { maxHeight: 90 },
  tabs: {
    flexDirection: "row",
    backgroundColor: colors.bg2,
    borderRadius: 12,
    padding: 3,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  selected: { backgroundColor: colors.accent },
  tabLabel: { color: colors.fg, fontWeight: "600" },
  selectedLabel: { color: colors.accentText },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingRight: 20,
  },
});
