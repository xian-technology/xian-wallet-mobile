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
  describePrivatePayment,
  formatPrivateXianAmount,
  parsePrivateXianAmount,
  privateXianInvoiceFingerprint,
  PRIVATE_PAYMENT_CHI,
  PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES,
  PRIVATE_XIAN_ONE_PIECE,
  readPrivateXianInvoice,
  type PrivatePaymentIntent,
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
import { Disclosure } from "../components/Disclosure";
import { CODE_INPUT, Input, SECRET_INPUT } from "../components/Input";
import { Group, Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { Txt } from "../components/Txt";
import { RADIUS, themed, useColors } from "../theme";
import { createPrivatePayments } from "../lib/private-payments";
import { PrivateEngine } from "../private/PrivateEngine";
import type { PrivateEngineBridge } from "../private/bridge";
import { formatNumber } from "../lib/format";
import { formatFee } from "../lib/unused-chi";
import { useWallet } from "../lib/wallet-context";
import { activityNetworkKey, finalizeLocalActivityTx } from "../lib/local-activity";
import type { RootStackScreenProps, PrivateSection } from "../navigation/types";

/** How a submitted transaction ended; `payment` is unknown for one from an earlier visit. */
function receiptNotice(
  receipt: { finalized: boolean; failed?: boolean },
  payment?: PrivatePaymentReview,
): { text: string; tone: Tone } {
  if (receipt.failed) return { text: "The transaction failed. No XIAN moved, but the network kept its fee.", tone: "danger" };
  if (receipt.finalized) return { text: payment ? describePrivatePayment(payment).done : "The transaction is confirmed.", tone: "ok" };
  return { text: "Sent, but not confirmed yet. Do not send it again: check it below.", tone: "warning" };
}

/** An empty limit means the usual one. Only a public allowance may be estimated by the node. */
function feeLimit(op: PrivatePaymentOperation, typed: string): PrivatePaymentIntent["chi"] {
  if (!typed) return op === "allowance" ? "estimate" : PRIVATE_PAYMENT_CHI[op];
  if (!/^[1-9][0-9]*$/.test(typed) || !Number.isSafeInteger(Number(typed)))
    throw Error("Enter the highest fee as a whole number of chi, or leave it empty.");
  return Number(typed);
}

const ONE_PIECE_NOTE =
  "A payment always uses two private pieces, and you have only one. Add an empty second one with your password. It costs only the network fee.";

const shortInvoice = (invoice: string) => `${invoice.slice(0, 17)}…${invoice.slice(-12)}`;

/** The fingerprint lets two people compare an invoice too long to read out. */
function Fingerprint({ invoice }: { invoice: string }) {
  return <Fact label="Invoice fingerprint (SHA-256)" value={privateXianInvoiceFingerprint(invoice)} mono />;
}

function PaymentReview({ review }: { review: PrivatePaymentReview }) {
  const [expanded, setExpanded] = useState(false);
  const { title, note } = describePrivatePayment(review);
  const isInvoice = review.recipient.startsWith("xmi1:");
  const destination = isInvoice ? shortInvoice(review.recipient) : review.recipient || "Your private wallet";
  return (
    <>
      <Statement title={`${formatPrivateXianAmount(review.amount)} XIAN`} note={note} />
      <Card title={title}>
        {review.op === "allowance"
          ? <Fact label="Who may take it" value="The private pool" />
          : <Fact label="To" value={destination} mono={review.recipient !== ""} />}
        {isInvoice && <Fingerprint invoice={review.recipient} />}
        <Fact label="Highest fee" value={formatFee(review.chi, review.chiRate)} />
        <Fact label="Account that pays the fee" value={review.sender} mono />
        <Txt kind="note" tone="muted">
          You usually pay a little less than the highest fee. The network also charges half of the chi you do not use.
        </Txt>
        <Disclosure title="Network details">
          <Fact label="Network" value={review.scope.chain_id} mono />
          <Fact label="Pool" value={review.scope.pool_id} mono />
          <Fact label="Checked at block" value={String(review.height)} />
        </Disclosure>
        {isInvoice && (
          <Button title={expanded ? "Hide full invoice" : "Show full invoice"} variant="ghost" onPress={() => setExpanded(!expanded)} />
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
  const [node, setNode] = useState("");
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
    spendable: string;
    height: string;
  } | null>(null);
  const [onePiece, setOnePiece] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: Tone } | null>(null),
    [progress, setProgress] = useState("");
  const setMessage = (text: string) => setNotice(text ? { text, tone: "muted" } : null);
  const fail = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    if (text === PRIVATE_XIAN_ONE_PIECE) setOnePiece(true);
    setNotice({ text, tone: "danger" });
  };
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
    setOnePiece(false);
    setMove(null);
    setProgress("Checking private wallet…");
    setMessage("");
    product
      .run({ action: "status" })
      .then((r) => {
        if (id !== generation.current) return;
        setChecked(true); setEnabled(!!r.configured);
        setExists(!!r.exists);
        setNode(r.node ?? "");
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
    if (!value) throw Error("Enter the password of your private wallet.");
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
    setChi("");
    setMessage("");
    top();
  };
  /** Runs what a press starts, and shows it when the form is not complete. */
  const press = (start: () => void) => () => {
    try {
      start();
    } catch (error) {
      fail(error);
      top();
    }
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
        setNotice(receiptNotice(r.receipt, input.action === "approve" ? review ?? undefined : undefined));
        setBalance(null);
        setOnePiece(false);
        // After an empty deposit the payment it was made for can go on.
        if (!r.receipt.failed && review?.op !== "allowance" && review?.amount !== "0") emptyForm();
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
          if (allowance && r.receipt.finalized && !r.receipt.failed) {
            setMove(review.amount === "0" ? "allowance" : "deposit");
            setChi("");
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
          spendable: formatPrivateXianAmount(String(r.spendable)),
          height: String(r.height),
        });
      if (r.balance !== undefined) setOnePiece(r.balance !== "0" && r.spendable === "0");
      if (r.backup) {
        const saved = await saveFile("xian-private-wallet.json", r.backup, current);
        if (saved && current()) setMessage("Backup saved.");
      }
      if (
        current() &&
        (input.action === "create" || input.action.startsWith("restore"))
      )
        setMessage(
          "Private wallet ready. Save its backup under Manage.",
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
    void perform("Reading the invoice…", async (current) => {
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
        setMessage("Invoice loaded.");
      }
    });
  }
  const reviewIntent = (intent: PrivatePaymentIntent, password: string) =>
    run("Preparing the transaction on this device…", { action: "prepare", password, intent });
  function destination(op: PrivatePaymentOperation) {
    if (op === "withdraw") return recipient.trim();
    if (op === "allowance" || (op === "deposit" && !recipient)) return "";
    if (!recipient) throw Error("Enter the invoice of the receiver.");
    return readPrivateXianInvoice(recipient);
  }
  function prepare() {
    if (!op) return;
    const intent: PrivatePaymentIntent = {
      op,
      amount: parsePrivateXianAmount(amount.trim()),
      recipient: destination(op),
      chi: feeLimit(op, chi.trim()),
    };
    if (op !== "allowance") return reviewIntent(intent, takePassword());
    void perform("Preparing the transaction on this device…", async (current) => {
      const { allowance } = await product.run({ action: "allowance" });
      if (!current()) return;
      if (allowance === intent.amount) setMove("deposit");
      else await execute({ action: "prepare", password: "", intent }, current);
    });
  }
  const revoke = () => reviewIntent({ op: "allowance", amount: "0", recipient: "", chi: "estimate" }, "");
  const addPiece = () =>
    reviewIntent({ op: "deposit", amount: "0", recipient: "", chi: PRIVATE_PAYMENT_CHI.deposit }, takePassword());
  function switchSection(next: PrivateSection) {
    if (inFlight.current || review) return;
    setSection(next);
    emptyForm();
    setSecret("");
    setInvoice("");
    setMessage("");
    setOnePiece(false);
    setEditingPin(false);
    top();
  }
  const busy = !!progress;
  const locked = busy || !!review;
  const password = (
    <Input {...SECRET_INPUT} label="Private wallet password" value={secret} onChangeText={setSecret} secureTextEntry />
  );
  const needsPiece = onePiece && !pending && section !== "receive";
  const usualChi = !op || op === "allowance" ? null : PRIVATE_PAYMENT_CHI[op];
  const destinationInput = (
    <>
      <Input
        {...CODE_INPUT}
        mono
        label={op === "withdraw" ? "Public XIAN account" : "Invoice of the receiver"}
        placeholder={op === "withdraw" ? "Leave empty for your own account" : undefined}
        value={recipient}
        editable={!busy}
        onChangeText={setRecipient}
        style={{ maxHeight: 104 }}
        multiline
        maxLength={PRIVATE_XIAN_INVOICE_FILE_MAX_BYTES}
      />
      {op !== "withdraw" && (
        <>
          <Button title="Open invoice file" icon="folder" variant="secondary" disabled={busy} onPress={() => importInvoice(true)} />
          <Button title="Paste invoice" icon="clipboard" variant="secondary" disabled={busy} onPress={() => importInvoice(false)} />
        </>
      )}
    </>
  );
  return (
    <Screen
      scrollRef={page}
      footer={review && (
        <>
          <Button
            title="Confirm"
            variant="sign"
            disabled={busy}
            onPress={() => {
              setReview(null);
              run("Sending the transaction and waiting for its confirmation…", {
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
              run("Cancelling…", { action: "cancel" });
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
          title="Turn on private XIAN"
          subtitle="Your wallet asks the node you selected which private payments exist. That node could hide payments or make them up, so turn this on only with a node you run or trust."
        >
          <Fact label="Your node" value={node || state.rpcUrl} mono />
          {editingPin && scope && (
            <>
              <Fact label="Network" value={scope.chain_id} mono />
              <Fact label="Pool" value={scope.pool_id} mono />
            </>
          )}
          {!editingPin && (
            <Button
              title="Turn on private XIAN"
              disabled={busy}
              onPress={() => run("Checking the node…", { action: "configure" })}
            />
          )}
          <Disclosure title="Use a profile from the node operator">
            <Input {...CODE_INPUT} mono label="Network profile (JSON)" value={pin} onChangeText={setPin} multiline />
            <Button
              title="Check and turn on"
              variant="secondary"
              disabled={busy}
              onPress={() => run("Checking the node…", { action: "configure", file: pin })}
            />
            {!exists && (
              <>
                <Txt kind="note" tone="muted">With a profile you can also restore a private wallet while the node is offline.</Txt>
                {password}
                <Button
                  title="Restore offline with this profile"
                  variant="secondary"
                  disabled={busy}
                  onPress={press(() => restore(true))}
                />
              </>
            )}
          </Disclosure>
          {editingPin && (
            <Button
              title="Back"
              variant="ghost"
              disabled={busy}
              onPress={() => {
                setEditingPin(false);
                setPin("");
              }}
            />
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
            onPress={press(() =>
              run("Creating private wallet…", {
                action: "create",
                password: takePassword(),
              }),
            )}
          />
          <Button title="Restore encrypted backup" variant="secondary" disabled={busy} onPress={press(() => restore())} />
        </Card>
      )}
      {enabled && !!pending && (
        <Card
          title="Waiting for confirmation"
          subtitle="You confirmed this transaction and it is saved on this device. Check it before you start another payment."
        >
          <Txt selectable kind="mono">{pending}</Txt>
          <Button
            title="Check transaction"
            disabled={busy}
            onPress={() =>
              run("Checking the transaction…", { action: "resume" })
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
                subtitle="Create an invoice for one payment and give it only to the payer. Use a new one each time."
              >
                {password}
                <Button
                  title="New invoice"
                  disabled={busy}
                  onPress={press(() =>
                    run("Creating the invoice…", {
                      action: "invoice",
                      password: takePassword(),
                    }),
                  )}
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
                          if (current()) setMessage("Invoice copied.");
                        })
                      }
                    />
                  </>
                )}
              </Card>
            )}
            {needsPiece && op && (
              <Card title="Prepare for spending" subtitle={ONE_PIECE_NOTE}>
                {password}
                <Button title="Prepare for spending" disabled={busy} onPress={press(addPiece)} />
              </Card>
            )}
            {section === "manage" && !move && (
              <>
                <Card title="Private balance">
                  {balance && <Amount kind="display" value={balance.amount} unit="XIAN" />}
                  <Txt kind="note" tone="muted">
                    {balance
                      ? [
                          !onePiece && balance.spendable !== balance.amount && `One payment can move up to ${balance.spendable} XIAN.`,
                          `Checked at block ${balance.height}.`,
                        ].filter(Boolean).join(" ")
                      : "Only you can see it. Your password opens your notes on this device."}
                  </Txt>
                  {password}
                  <Button
                    title="Show balance"
                    disabled={busy}
                    onPress={press(() =>
                      run("Looking for your payments…", {
                        action: "balance",
                        password: takePassword(),
                      }),
                    )}
                  />
                  {needsPiece && (
                    <>
                      <Txt kind="note">{ONE_PIECE_NOTE}</Txt>
                      <Button title="Prepare for spending" variant="secondary" disabled={busy} onPress={press(addPiece)} />
                    </>
                  )}
                </Card>
                <Group title="Move XIAN">
                  <Row
                    title="Add XIAN"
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
                    note="Opens only with its password"
                    icon="file-text"
                    disabled={busy}
                    onPress={() =>
                      run("Exporting encrypted backup…", { action: "export" })
                    }
                  />
                  <Row
                    title="Node"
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
            {!pending && op && section !== "receive" && !needsPiece && (
              <Card
                title={op === "transfer" ? "Pay privately" : op === "withdraw" ? "Withdraw XIAN" : "Add XIAN"}
                subtitle={op === "allowance"
                  ? "This takes two steps: First you allow the private pool to take the amount, then you add it."
                  : op === "deposit"
                    ? "Step 2 of 2: Enter your password to add the XIAN."
                    : describePrivatePayment({ op, amount: "" }).note}
              >
                <Input
                  label="Amount in XIAN"
                  value={amount}
                  editable={!busy && op !== "deposit"}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                />
                {op === "deposit"
                  ? <Disclosure title="Deposit into someone else’s invoice">{destinationInput}</Disclosure>
                  : op !== "allowance" && destinationInput}
                {op !== "allowance" && password}
                <Disclosure title="Fee limit">
                  <Input
                    label="Highest fee in chi"
                    placeholder={usualChi ? String(usualChi) : "Estimated by your node"}
                    value={chi}
                    onChangeText={setChi}
                    keyboardType="number-pad"
                  />
                  <Txt kind="note" tone="muted">
                    {usualChi
                      ? `Leave it empty to use ${formatNumber(usualChi)} chi, which is enough on a network with the usual costs. The payment stays on this device until you confirm it.`
                      : "Leave it empty to let your node estimate the fee. The node then sees this permission before you confirm it."}
                  </Txt>
                </Disclosure>
                <Button
                  title={op === "allowance" || op === "deposit" ? "Continue" : "Review payment"}
                  disabled={busy}
                  onPress={press(prepare)}
                />
                {op === "deposit" && (
                  <Button title="Stop and remove the permission" variant="secondary" disabled={busy} onPress={revoke} />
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
        <Card title="Latest transaction">
          <Txt kind="label" tone={receipt.failed ? "danger" : receipt.finalized ? "ok" : "warning"}>
            {receipt.failed
              ? "Failed"
              : receipt.finalized
                ? "Confirmed"
                : "Waiting for confirmation"}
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
