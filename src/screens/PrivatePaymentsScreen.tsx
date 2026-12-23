import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { pickPrivateFile, saveFile, sharePrivateFile } from "../lib/private-files";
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
import { Amount } from "../components/Amount";
import { Banner, type Tone, Statement } from "../components/Banner";
import { Button } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { CODE_INPUT, Input, SECRET_INPUT } from "../components/Input";
import { Group, Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { Txt } from "../components/Txt";
import { RADIUS, themed, useColors } from "../theme";
import { createPrivatePayments } from "../lib/private-payments";
import { PrivateEngine } from "../private/PrivateEngine";
import type { PrivateEngineBridge } from "../private/bridge";
import { formatNumber } from "../lib/format";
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
    "The public allowance authorizes the pool to take this exact amount.",
  deposit: "Your public account and deposit amount appear on chain.",
  transfer:
    "Your fee payer and transaction timing are public. The payment amount and recipient are shielded.",
  withdraw: "The withdrawal amount and destination account appear on chain.",
};

const FINALIZED: Record<PrivatePaymentOperation, string> = {
  allowance: "Allowance finalized.",
  deposit: "Deposit finalized. The XIAN is in your private balance.",
  transfer: "Private payment finalized.",
  withdraw: "Withdrawal finalized. The XIAN is on the public account.",
};

/** How a submitted transaction ended; `op` is unknown for one from an earlier visit. */
function receiptNotice(receipt: { finalized: boolean; failed?: boolean }, op?: PrivatePaymentOperation): { text: string; tone: Tone } {
  if (receipt.failed) return { text: "The transaction failed on chain. No XIAN was moved.", tone: "danger" };
  if (receipt.finalized) return { text: op ? FINALIZED[op] : "The transaction is finalized.", tone: "ok" };
  return { text: "Submitted. Do not send it again: check the pending transaction for its result.", tone: "warning" };
}

const shortInvoice = (invoice: string) => `${invoice.slice(0, 17)}…${invoice.slice(-12)}`;

/** The fingerprint lets two people compare an invoice too long to read out. */
function Fingerprint({ invoice }: { invoice: string }) {
  return <Fact label="Invoice fingerprint (SHA-256)" value={privateXianInvoiceFingerprint(invoice)} mono />;
}

function PaymentReview({ review }: { review: PrivatePaymentReview }) {
  const [expanded, setExpanded] = useState(false);
  const isInvoice = review.recipient.startsWith("xmi1:");
  return (
    <>
      <Statement
        title={`${formatPrivateXianAmount(review.amount)} XIAN`}
        note={visibility[review.op]}
      />
      <Card title={`Review · ${operationTitle[review.op]}`}>
        <Fact
          label="Destination"
          value={isInvoice ? shortInvoice(review.recipient) : review.recipient || "Your private wallet"}
          mono={review.recipient !== ""}
        />
        {isInvoice && <Fingerprint invoice={review.recipient} />}
        <Fact label="Public fee payer" value={review.sender} mono />
        <Fact label="Maximum fee" value={`${formatNumber(review.chi)} chi`} />
        <Fact label="Network" value={review.scope.chain_id} mono />
        <Fact label="Pool" value={review.scope.pool_id} mono />
        <Fact label="Finalized height" value={String(review.height)} />
        <Txt kind="note" tone="muted">The fee includes execution and half of any unused chi, rounded down.</Txt>
        {isInvoice && (
          <Button title={expanded ? "Hide full invoice" : "Inspect full invoice"} variant="ghost" onPress={() => setExpanded(!expanded)} />
        )}
        {isInvoice && expanded && (
          <ScrollView nestedScrollEnabled style={{ maxHeight: 130 }}>
            <Txt selectable kind="mono">{review.recipient}</Txt>
          </ScrollView>
        )}
      </Card>
    </>
  );
}

export function PrivatePaymentsScreen({
  route,
}: Partial<Pick<RootStackScreenProps<"PrivatePayments">, "route">> = {}) {
  const { state, sessionDeadline, notifyActivityChanged } = useWallet();
  const colors = useColors();
  const styles = useStyles();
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
  const [notice, setNotice] = useState<{ text: string; tone: Tone } | null>(null),
    [progress, setProgress] = useState("");
  const setMessage = (text: string) => setNotice(text ? { text, tone: "muted" } : null);
  const fail = (error: unknown) => setNotice({ text: error instanceof Error ? error.message : String(error), tone: "danger" });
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
        if (id === generation.current) fail(e);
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
  /** What was sent must not stand there as if it still had to be. */
  const emptyForm = () => {
    setMove(null);
    setRecipient("");
    setAmount("");
    setChi("");
  };
  const top = () => page.current?.scrollTo({ y: 0, animated: false });
  /** A new form starts without the password and without the result of the last one. */
  const openMove = (next: "allowance" | "withdraw") => {
    setMove(next);
    setRecipient("");
    setSecret("");
    setMessage("");
    top();
  };
  async function perform(
    label: string,
    work: (current: () => boolean) => Promise<void>,
  ) {
    if (inFlight.current) return;
    const id = generation.current;
    const current = () =>
      id === generation.current &&
      Date.now() < sessionDeadline.current;
    inFlight.current = true;
    setMessage("");
    setProgress(label);
    top();
    try {
      if (current()) await work(current);
    } catch (e) {
      if (current()) fail(e);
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
        emptyForm();
        setSecret("");
        setReceipt(null);
        setBalance(null);
      }
      if (r.exists !== undefined) setExists(r.exists);
      if (r.review) setReview(r.review);
      if (r.receipt) {
        setReceipt(r.receipt);
        setNotice(receiptNotice(r.receipt, input.action === "approve" ? review?.op : undefined));
        setBalance(null);
        if (!r.receipt.failed && review?.op !== "allowance") emptyForm();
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
        const saved = await saveFile("xian-private-wallet.json", r.backup, current);
        if (saved && current()) setMessage("Backup saved.");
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
      fail(e);
      top();
    }
  }
  function switchSection(next: PrivateSection) {
    if (inFlight.current || review) return;
    setSection(next);
    emptyForm();
    setSecret("");
    setInvoice("");
    setMessage("");
    setEditingPin(false);
    top();
  }
  const busy = !!progress;
  const locked = busy || !!review;
  const password = (
    <Input {...SECRET_INPUT} label="Private wallet password" value={secret} onChangeText={setSecret} secureTextEntry />
  );
  const recipientLabel =
    op === "withdraw"
      ? "Public XIAN account"
      : op === "deposit"
        ? "Private invoice (optional for self-deposit)"
        : "Recipient’s private invoice";
  return (
    <Screen
      scrollRef={page}
      footer={review && (
        <>
          <Button
            title="Confirm and submit"
            variant="sign"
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
            variant="ghost"
            onPress={() => {
              setReview(null);
              run("Canceling review…", { action: "cancel" });
            }}
          />
        </>
      )}
    >
      <PrivateEngine attach={attach} />
      <View accessibilityRole="tablist" style={styles.tabs}>
        {(["send", "receive", "manage"] as const).map((s) => (
          <Pressable
            key={s}
            accessibilityRole="tab"
            accessibilityState={{ selected: s === section, disabled: locked }}
            disabled={locked}
            style={[styles.tab, section === s && styles.selected]}
            onPress={() => switchSection(s)}
          >
            <Txt kind="label" tone={section === s ? "ink" : "muted"}>
              {s === "send" ? "Send" : s === "receive" ? "Receive" : "Manage"}
            </Txt>
          </Pressable>
        ))}
      </View>
      {!!progress && (
        <View style={styles.progress}>
          <ActivityIndicator color={colors.ink} />
          <Txt kind="label" accessibilityLiveRegion="polite" style={{ flex: 1 }}>{progress}</Txt>
        </View>
      )}
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      {checked && (!enabled || editingPin) && !review && (
        <Card
          title="Validating node profile"
          subtitle="Private XIAN requires a trusted network profile. Your chosen validating node supplies the finalized pool history."
        >
          {editingPin && scope && (
            <>
              <Fact label="Network" value={scope.chain_id} mono />
              <Fact label="Pool" value={scope.pool_id} mono />
              <Fact label="Validating node" value={state.rpcUrl} mono />
            </>
          )}
          <Input {...CODE_INPUT} mono label="Trusted network profile JSON" value={pin} onChangeText={setPin} multiline />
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
          {editingPin && (
            <Button
              title="Cancel profile change"
              variant="ghost"
              disabled={busy}
              onPress={() => {
                setEditingPin(false);
                setPin("");
              }}
            />
          )}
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
        <Card
          title="Set up private XIAN"
          subtitle="Choose a unique password of at least 12 characters for a new wallet. To restore a backup, enter its original password."
        >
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
          <Button title="Restore encrypted backup" variant="secondary" disabled={busy} onPress={() => restore()} />
        </Card>
      )}
      {enabled && !!pending && (
        <Card
          title="Pending transaction"
          subtitle="Check the receipt or resubmit the same approved bytes before starting another payment."
        >
          <Txt selectable kind="mono">{pending}</Txt>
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
        <PaymentReview review={review} />
      ) : (
        enabled &&
        !editingPin &&
        exists && (
          <>
            {section === "receive" && (
              <Card
                title="Receive private XIAN"
                subtitle="Create a one-time invoice for one sender. Share the complete file or copy the invoice."
              >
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
                    <Fact label="Invoice" value={shortInvoice(invoice)} mono />
                    <Fingerprint invoice={invoice} />
                    <Button
                      title="Share invoice file"
                      icon="share"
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
                      icon="copy"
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
                  {balance && <Amount kind="display" value={balance.amount} unit="XIAN" />}
                  <Txt kind="note" tone="muted">
                    {balance
                      ? `Finalized at height ${balance.height}`
                      : "Only you can see it. Your password opens your notes on this device."}
                  </Txt>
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
                <Group title="Move XIAN">
                  <Row
                    title="Deposit XIAN"
                    note="From your public balance"
                    icon="arrow-down-left"
                    leads="in"
                    disabled={busy || !!pending}
                    onPress={() => openMove("allowance")}
                  />
                  <Row
                    title="Withdraw XIAN"
                    note="Back to a public account"
                    icon="arrow-up-right"
                    leads="in"
                    disabled={busy || !!pending}
                    onPress={() => openMove("withdraw")}
                  />
                </Group>
                <Group title="Backup and network">
                  <Row
                    title="Save encrypted backup"
                    note="With its password it recovers your notes"
                    icon="file-text"
                    disabled={busy}
                    onPress={() =>
                      run("Exporting encrypted backup…", { action: "export" })
                    }
                  />
                  <Row
                    title="Validating node profile"
                    note={state.activeNetworkName ?? state.activeNetworkId}
                    icon="server"
                    leads="in"
                    disabled={busy}
                    onPress={() => {
                      setEditingPin(!editingPin);
                      top();
                    }}
                  />
                </Group>
              </>
            )}
            {!pending && op && section !== "receive" && (
              <Card title={op === "transfer" ? "Pay with private XIAN" : operationTitle[op]} subtitle={visibility[op]}>
                {(op === "deposit" || op === "allowance") && (
                  <>
                    <Txt kind="note">First approve the exact amount, then review the deposit separately. Zero revokes an allowance.</Txt>
                    <Button
                      title={
                        op === "allowance"
                          ? "Use existing exact allowance"
                          : "Set deposit allowance"
                      }
                      variant="secondary"
                      disabled={busy}
                      onPress={() => {
                        if (op === "allowance") checkAllowance();
                        else openMove("allowance");
                      }}
                    />
                  </>
                )}
                <Input
                  label="Amount in XIAN"
                  value={amount}
                  editable={!busy && op !== "deposit"}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                />
                {op !== "allowance" && (
                  <Input
                    {...CODE_INPUT}
                    mono
                    label={recipientLabel}
                    value={recipient}
                    editable={!busy}
                    onChangeText={setRecipient}
                    style={{ maxHeight: 104 }}
                    multiline
                    maxLength={PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES}
                  />
                )}
                {(op === "transfer" || op === "deposit") && (
                  <>
                    <Button title="Open invoice file" icon="folder" variant="secondary" disabled={busy} onPress={() => importInvoice(true)} />
                    <Button title="Paste private invoice" icon="clipboard" variant="secondary" disabled={busy} onPress={() => importInvoice(false)} />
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
                  value={chi}
                  onChangeText={setChi}
                  keyboardType="number-pad"
                />
                <Txt kind="note" tone="muted">
                  {op === "allowance"
                    ? "For an estimate, share this public allowance and fee payer with your validating node before signing. A manual budget keeps the draft on this device."
                    : "Keep the prepared transaction on this device until you confirm. The sample fee budget is from a test network. Network costs can change."}
                </Txt>
                <Button title="Review payment" disabled={busy} onPress={() => prepare()} />
                {op === "allowance" && (
                  <Button title="Estimate with validating node" variant="secondary" disabled={busy} onPress={() => prepare(true)} />
                )}
                {section === "manage" && (
                  <Button title="Back to balance" variant="ghost" disabled={busy} onPress={() => switchSection("manage")} />
                )}
              </Card>
            )}
          </>
        )
      )}
      {receipt && !review && (
        <Card title="Latest receipt">
          <Txt kind="label" tone={receipt.failed ? "danger" : receipt.finalized ? "ok" : "warning"}>
            {receipt.failed
              ? "Failed on chain"
              : receipt.finalized
                ? "Finalized"
                : "Confirmation pending"}
          </Txt>
          <Txt selectable kind="mono">{receipt.hash}</Txt>
        </Card>
      )}
    </Screen>
  );
}
const useStyles = themed((colors) => ({
  tabs: { flexDirection: "row", padding: 4, borderRadius: 999, backgroundColor: colors.sunken },
  tab: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 999 },
  selected: { backgroundColor: colors.raised },
  progress: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: RADIUS, backgroundColor: colors.sunken }
}));
