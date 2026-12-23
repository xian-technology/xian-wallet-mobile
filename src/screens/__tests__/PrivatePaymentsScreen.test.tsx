import React from "react";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import * as Picker from "expo-document-picker";
import { render, fireEvent, waitFor, act } from "@testing-library/react-native";
import { privateXianInvoiceFingerprint } from "@xian-tech/client/matrict-product";
import { activityNetworkKey, finalizeLocalActivityTx } from "../../lib/local-activity";
import { PrivatePaymentsScreen } from "../PrivatePaymentsScreen";

const mockAllowance = jest.fn();
const mockRun = jest.fn(),
  mockNotify = jest.fn(),
  mockText = jest.fn(),
  mockWrite = jest.fn(),
  mockDelete = jest.fn();
const mockState = {
  publicKey: "alice",
  activeNetworkId: "local",
  rpcUrl: "http://localhost",
  unlocked: true,
};
const mockDeadline = { current: Infinity };
jest.mock("../../lib/private-payments", () => ({
  createPrivatePayments: () => ({
    activate: jest.fn(),
    dispose: jest.fn(),
    run: mockRun,
    depositAllowance: mockAllowance,
  }),
}));
jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => ({ state: mockState, sessionDeadline: mockDeadline, notifyActivityChanged: mockNotify }),
}));
jest.mock("../../lib/local-activity", () => ({
  ...jest.requireActual("../../lib/local-activity"),
  finalizeLocalActivityTx: jest.fn(async () => undefined),
}));
jest.mock("../../private/PrivateEngine", () => ({ PrivateEngine: () => null }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({
  shareAsync: jest.fn(),
  isAvailableAsync: jest.fn(),
}));
jest.mock("expo-clipboard", () => ({
  getStringAsync: jest.fn(),
  setStringAsync: jest.fn(),
}));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache" } },
  Directory: class {
    exists = true;
    create() {}
    delete = mockDelete;
  },
  File: class {
    exists = true;
    size = 12869;
    uri = "file:///cache/file";
    text = mockText;
    write = mockWrite;
    delete = mockDelete;
  },
}));
const invoice = "xmi1:" + "A".repeat(12864);
const receiptHash = "ab".repeat(32);
const status = { configured: true, exists: true };
beforeEach(() => {
  jest.clearAllMocks();
  mockState.activeNetworkId = "local";
  mockRun.mockImplementation(async (input) => {
    switch (input.action) {
      case "status":
        return status;
      case "prepare":
        return {
          review: {
            ...input.intent,
            id: "review",
            height: "26",
            sender: "fee-payer",
            scope: { chain_id: "local", pool_id: "pool" },
          },
        };
      case "approve":
        return { receipt: { hash: receiptHash, finalized: true } };
      case "invoice":
        return { invoice };
      case "balance":
        return { balance: "100000001", height: "33" };
      default:
        throw Error("unexpected command " + input.action);
    }
  });
});
const route = (section: "send" | "receive" | "manage") => ({
  name: "PrivatePayments" as const,
  key: "private",
  params: { section },
});
it("offers profile verification and offline recovery without exposing spend actions", async () => {
  mockRun.mockResolvedValue({ configured: false, exists: false });
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await s.findByText("Verify and enable");
  expect(s.queryByText("Review payment")).toBeNull();
  expect(s.getByText("Restore offline with this profile")).toBeTruthy();
});
it("reviews a public withdrawal in exact XIAN with a capped public fee before signing", async () => {
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Withdraw XIAN"));
  await fireEvent.changeText(
    s.getByLabelText("Private wallet password"),
    "secret",
  );
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "0.00000013");
  await fireEvent.changeText(
    s.getByLabelText("Public XIAN account"),
    "f".repeat(64),
  );
  await fireEvent.changeText(
    s.getByLabelText("Maximum fee budget in chi"),
    "456",
  );
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText("0.00000013 XIAN");
  expect(s.getByText("456 chi")).toBeTruthy();
  expect(s.getByText("f".repeat(64))).toBeTruthy();
  expect(mockRun).not.toHaveBeenCalledWith({ action: "approve", id: "review" });
  await fireEvent.press(s.getByText("Confirm and submit"));
  await s.findByText("Finalized");
  expect(s.getByText(receiptHash)).toBeTruthy();
  expect(mockNotify).toHaveBeenCalledWith(
    expect.objectContaining({
      txHash: receiptHash,
      function: "withdraw",
      kwargs: {},
      finalized: true,
    }),
  );
});
it.each([
  [{ finalized: true }, "Withdrawal finalized. The XIAN is on the public account.", true],
  [{ finalized: true, failed: true }, "The transaction failed on chain. No XIAN was moved.", false],
  [{ finalized: false }, "Submitted. Do not send it again: check the pending transaction for its result.", true]
])("says at the top how a payment ended (%j), and does not leave a sent one in the form", async (receipt, text, emptied) => {
  const answer = mockRun.getMockImplementation()!;
  mockRun.mockImplementation(async (cmd) => (cmd.action === "approve" ? { receipt: { hash: receiptHash, ...receipt } } : answer(cmd)));
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Withdraw XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "0.00000013");
  await fireEvent.changeText(s.getByLabelText("Public XIAN account"), "f".repeat(64));
  await fireEvent.changeText(s.getByLabelText("Maximum fee budget in chi"), "456");
  await fireEvent.press(s.getByText("Review payment"));
  await fireEvent.press(await s.findByText("Confirm and submit"));
  await s.findByText(text);
  if (emptied) {
    await fireEvent.press(await s.findByText("Withdraw XIAN"));
    expect(s.queryByText(text)).toBeNull();
  }
  expect(s.getByLabelText("Amount in XIAN").props.value).toBe(emptied ? "" : "0.00000013");
});
it("shows only verified note balances, and requires separate allowance and deposit approvals", async () => {
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Check finalized balance"));
  await s.findByText("1.00000001 XIAN");
  await s.findByText("Finalized at height 33");
  await fireEvent.press(s.getByText("Deposit XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1.25");
  await fireEvent.changeText(
    s.getByLabelText("Maximum fee budget in chi"),
    "456",
  );
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText("Review · Deposit allowance");
  await fireEvent.press(s.getByText("Confirm and submit"));
  await s.findByText(
    "Allowance finalized. Review the deposit to move your XIAN.",
  );
  expect(
    mockRun.mock.calls.filter(([cmd]) => cmd.action === "approve"),
  ).toHaveLength(1);
  expect(s.getByLabelText("Amount in XIAN").props.value).toBe("1.25");
  expect(s.getByText("Set deposit allowance")).toBeTruthy();
});
it("blocks replacement until the already approved transaction is resolved", async () => {
  let pending = true;
  mockRun.mockImplementation(async (input) => {
    if (input.action === "status")
      return { ...status, pendingHash: pending ? "A".repeat(64) : undefined };
    pending = false;
    return { receipt: { hash: "A".repeat(64), failed: true, finalized: true } };
  });
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await s.findByText("Check or resubmit approved transaction");
  expect(s.queryByText("Review payment")).toBeNull();
  await fireEvent.press(s.getByText("Check or resubmit approved transaction"));
  await s.findByText("Failed on chain");
  await s.findByText("Review payment");
  expect(finalizeLocalActivityTx).toHaveBeenCalledWith(activityNetworkKey(mockState), "A".repeat(64), false);
});
it("loads a complete user-selected invoice, shows its fingerprint and allows full verification", async () => {
  jest.mocked(Picker.getDocumentAsync).mockResolvedValue({
    canceled: false,
    assets: [
      {
        uri: "file:///selected",
        name: "cli.xmi",
        lastModified: 0,
        size: invoice.length,
      },
    ],
  });
  mockText.mockResolvedValue(invoice + "\n");
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await fireEvent.press(await s.findByText("Open invoice file"));
  await waitFor(() =>
    expect(s.getByLabelText("Recipient’s private invoice").props.value).toBe(
      invoice,
    ),
  );
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1");
  await fireEvent.changeText(
    s.getByLabelText("Maximum fee budget in chi"),
    "450",
  );
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText(privateXianInvoiceFingerprint(invoice));
  expect(s.queryByText(invoice)).toBeNull();
  await fireEvent.press(s.getByText("Inspect full invoice"));
  expect(s.getByText(invoice)).toBeTruthy();
  expect(s.getByText("Confirm and submit")).toBeTruthy();
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
});
it("rejects oversized invoices before loading the file and preserves a draft on cancel", async () => {
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await s.findByText("Open invoice file");
  await fireEvent.changeText(
    s.getByLabelText("Recipient’s private invoice"),
    "draft",
  );
  jest
    .mocked(Picker.getDocumentAsync)
    .mockResolvedValueOnce({ canceled: true, assets: null })
    .mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: "file://untrusted",
          name: "big.xmi",
          lastModified: 0,
          size: 40000,
        },
      ],
    });
  await fireEvent.press(s.getByText("Open invoice file"));
  await fireEvent.press(s.getByText("Open invoice file"));
  await s.findByText(/at most 32 KiB/);
  expect(mockText).not.toHaveBeenCalled();
  expect(s.getByLabelText("Recipient’s private invoice").props.value).toBe(
    "draft",
  );
});
it("shares the complete receive invoice and shows the same fingerprint as payment review", async () => {
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
  const s = await render(<PrivatePaymentsScreen route={route("receive")} />);
  await fireEvent.press(await s.findByText("New one-time invoice"));
  await s.findByText(privateXianInvoiceFingerprint(invoice));
  await fireEvent.press(s.getByText("Share invoice file"));
  expect(mockWrite).toHaveBeenCalledWith(invoice);
  expect(mockDelete).toHaveBeenCalled();
});
it("drops a late import after changing network and returning to the same account", async () => {
  let finish!: (value: string) => void;
  jest.mocked(Clipboard.getStringAsync).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await fireEvent.press(await s.findByText("Paste private invoice"));
  mockState.activeNetworkId = "other";
  await s.rerender(<PrivatePaymentsScreen route={route("send")} />);
  mockState.activeNetworkId = "local";
  await s.rerender(<PrivatePaymentsScreen route={route("send")} />);
  await act(async () => {
    finish(invoice);
  });
  expect(s.getByLabelText("Recipient’s private invoice").props.value).toBe("");
});

it("shows a failure as one, and success not", async () => {
  jest.mocked(Clipboard.getStringAsync).mockResolvedValue(invoice);
  mockRun.mockImplementation(async (cmd) => {
    if (cmd.action === "status") return status;
    throw new Error("The node did not answer.");
  });
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await fireEvent.press(await s.findByText("Paste private invoice"));
  await s.findByText("Complete one-time invoice loaded.");
  expect(s.queryByRole("alert")).toBeNull();
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "nonsense");
  await fireEvent.press(s.getByText("Review payment"));
  expect(s.getByRole("alert")).toBeTruthy();
});

it.each([
  ["keeps work that began before the last touch", 60_000, invoice],
  ["drops work that ends after the wallet is due to lock", -1, ""],
])("%s", async (_name, left, expected) => {
  let finish!: (value: string) => void;
  jest.mocked(Clipboard.getStringAsync).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  mockDeadline.current = Date.now() + 30_000;
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await fireEvent.press(await s.findByText("Paste private invoice"));
  mockDeadline.current = Date.now() + left;
  await act(async () => { finish(invoice); });
  expect(s.getByLabelText("Recipient’s private invoice").props.value).toBe(expected);
  mockDeadline.current = Infinity;
});

it("estimates only a public allowance with explicit consent and reviews the numeric cap before signing", async () => {
  mockRun.mockImplementation(async (cmd) =>
    cmd.action === "status"
      ? status
      : {
          review: {
            ...cmd.intent,
            chi: 409,
            sender: "fee-payer",
            id: "estimated",
            scope: { chain_id: "local", pool_id: "pool" },
            height: "55",
          },
        },
  );
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Deposit XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1");
  await fireEvent.press(s.getByText("Estimate with validating node"));
  expect(mockRun).toHaveBeenCalledWith({
    action: "prepare",
    password: "",
    intent: {
      chi: "estimate",
      amount: "100000000",
      op: "allowance",
      recipient: "",
    },
  });
  await s.findByText("409 chi");
  expect(mockRun).not.toHaveBeenCalledWith({
    action: "approve",
    id: "estimated",
  });
});

it("resumes a deposit only when its finalized public allowance matches the exact amount", async () => {
  mockAllowance.mockResolvedValueOnce("12").mockResolvedValueOnce("13");
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Deposit XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "0.00000013");
  await fireEvent.press(s.getByText("Use existing exact allowance"));
  await s.findByText(/current public allowance must equal/);
  await fireEvent.press(s.getByText("Use existing exact allowance"));
  await s.findByText("Exact allowance verified. Review the deposit.");
  expect(s.getByLabelText("Amount in XIAN").props.editable).toBe(false);
  expect(s.queryByText("Estimate with validating node")).toBeNull();
  expect(mockRun).not.toHaveBeenCalledWith(
    expect.objectContaining({ action: "approve" }),
  );
});
