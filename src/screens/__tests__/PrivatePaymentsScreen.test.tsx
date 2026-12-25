import React from "react";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import * as Picker from "expo-document-picker";
import { render, fireEvent, waitFor, act } from "@testing-library/react-native";
import { PRIVATE_XIAN_ONE_PIECE, privateXianInvoiceFingerprint } from "@xian-tech/client/matrict-product";
import { activityNetworkKey, finalizeLocalActivityTx } from "../../lib/local-activity";
import { PrivatePaymentsScreen } from "../PrivatePaymentsScreen";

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
            chi: input.intent.chi === "estimate" ? 409 : input.intent.chi,
            chiRate: 500,
            scope: { chain_id: "local", pool_id: "pool" },
          },
        };
      case "allowance":
        return { allowance: "0" };
      case "configure":
        return { configured: true };
      case "approve":
        return { receipt: { hash: receiptHash, finalized: true } };
      case "invoice":
        return { invoice };
      case "balance":
        return { balance: "100000001", spendable: "100000001", height: "33" };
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
it("turns private XIAN on with one press, and keeps the operator's profile for those who have one", async () => {
  const answer = mockRun.getMockImplementation()!;
  let configured = false;
  mockRun.mockImplementation(async (cmd) => {
    if (cmd.action === "status") return { configured, exists: false, node: "http://my-node" };
    configured ||= cmd.action === "configure";
    return answer(cmd);
  });
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await s.findByText("http://my-node");
  expect(s.queryByText("Review payment")).toBeNull();
  expect(s.queryByText("Check and turn on")).toBeNull();
  await fireEvent.press(s.getByText("Use a profile from the node operator"));
  expect(s.getByText("Restore offline with this profile")).toBeTruthy();
  await fireEvent.press(s.getByRole("button", { name: "Turn on private XIAN" }));
  await s.findByText("Create private wallet");
  expect(mockRun).toHaveBeenCalledWith({ action: "configure" });
  await fireEvent.press(s.getByText("Create private wallet"));
  await s.findByText("Enter the password of your private wallet.");
  expect(mockRun).not.toHaveBeenCalledWith(expect.objectContaining({ action: "create" }));
});
it("withdraws to the wallet's own account when the account stays empty", async () => {
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Withdraw XIAN"));
  expect(s.getByPlaceholderText("Leave empty for your own account")).toBeTruthy();
  await fireEvent.changeText(s.getByLabelText("Private wallet password"), "secret");
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1");
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText("1 XIAN");
  expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({
    action: "prepare", intent: expect.objectContaining({ op: "withdraw", recipient: "" })
  }));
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
  await fireEvent.press(s.getByText("Fee limit"));
  await fireEvent.changeText(s.getByLabelText("Highest fee in chi"), "nonsense");
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText(/whole number of chi/);
  await fireEvent.changeText(s.getByLabelText("Highest fee in chi"), "456");
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText("0.00000013 XIAN");
  expect(s.getByText("0.912 XIAN (456 chi)")).toBeTruthy();
  expect(s.getByText("f".repeat(64))).toBeTruthy();
  expect(mockRun).not.toHaveBeenCalledWith({ action: "approve", id: "review" });
  await fireEvent.press(s.getByText("Confirm"));
  await s.findByText("Confirmed");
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
  [{ finalized: true }, "Done. The XIAN is on the public account.", true],
  [{ finalized: true, failed: true }, "The transaction failed. No XIAN moved, but the network kept its fee.", false],
  [{ finalized: false }, "Sent, but not confirmed yet. Do not send it again: check it below.", true]
])("says at the top how a payment ended (%j), and does not leave a sent one in the form", async (receipt, text, emptied) => {
  const answer = mockRun.getMockImplementation()!;
  mockRun.mockImplementation(async (cmd) => (cmd.action === "approve" ? { receipt: { hash: receiptHash, ...receipt } } : answer(cmd)));
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Withdraw XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "0.00000013");
  await fireEvent.changeText(s.getByLabelText("Public XIAN account"), "f".repeat(64));
  await fireEvent.changeText(s.getByLabelText("Private wallet password"), "secret");
  await fireEvent.press(s.getByText("Review payment"));
  await fireEvent.press(await s.findByText("Confirm"));
  await s.findByText(text);
  if (emptied) {
    await fireEvent.press(await s.findByText("Withdraw XIAN"));
    expect(s.queryByText(text)).toBeNull();
  }
  expect(s.getByLabelText("Amount in XIAN").props.value).toBe(emptied ? "" : "0.00000013");
});
it("adds XIAN in two guided steps, each with its own review", async () => {
  const s = await render(<PrivatePaymentsScreen />);
  const press = async (title: string) => fireEvent.press(await s.findByText(title));
  await press("Add XIAN");
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1.25");
  expect(s.queryByLabelText("Private wallet password")).toBeNull();
  await press("Continue");
  await s.findByText("Step 1 of 2: give permission");
  await s.findByText("0.818 XIAN (409 chi)");
  expect(mockRun).toHaveBeenCalledWith({
    action: "prepare", password: "",
    intent: { op: "allowance", amount: "125000000", recipient: "", chi: "estimate" },
  });
  await press("Confirm");
  await s.findByText(/^Step 2 of 2/);
  expect(mockRun.mock.calls.filter(([cmd]) => cmd.action === "approve")).toHaveLength(1);
  expect(s.getByLabelText("Amount in XIAN").props).toMatchObject({ value: "1.25", editable: false });

  await press("Stop and remove the permission");
  await s.findByText("Remove the permission");
  await press("Cancel");
  await fireEvent.changeText(await s.findByLabelText("Private wallet password"), "secret");
  await press("Continue");
  await s.findByText("Step 2 of 2: add XIAN");
  expect(mockRun).toHaveBeenCalledWith({
    action: "prepare", password: "secret",
    intent: { op: "deposit", amount: "125000000", recipient: "", chi: 5600 },
  });
});
it("goes straight to the deposit when the pool may already take exactly this amount", async () => {
  const answer = mockRun.getMockImplementation()!;
  mockRun.mockImplementation(async (cmd) => (cmd.action === "allowance" ? { allowance: "13" } : answer(cmd)));
  const s = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await s.findByText("Add XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "0.00000013");
  await fireEvent.press(s.getByText("Continue"));
  await s.findByText(/^Step 2 of 2/);
  expect(mockRun).not.toHaveBeenCalledWith(expect.objectContaining({ action: "prepare" }));
});
it("shows the balance, what one payment can move, and prepares a single piece for spending", async () => {
  const answer = mockRun.getMockImplementation()!;
  const balances = [
    { balance: "2200000000", spendable: "1500000000", height: "33" },
    { balance: "2200000000", spendable: "0", height: "34" },
  ];
  mockRun.mockImplementation(async (cmd) => (cmd.action === "balance" ? balances.shift() : answer(cmd)));
  const s = await render(<PrivatePaymentsScreen />);
  const show = async () => {
    await fireEvent.changeText(await s.findByLabelText("Private wallet password"), "secret");
    await fireEvent.press(s.getByText("Show balance"));
  };
  await show();
  await s.findByText("22 XIAN");
  await s.findByText("One payment can move up to 15 XIAN. Checked at block 33.");
  expect(s.queryByText("Prepare for spending")).toBeNull();
  await show();
  await s.findByText("Checked at block 34.");
  await fireEvent.changeText(s.getByLabelText("Private wallet password"), "secret");
  await fireEvent.press(s.getByText("Prepare for spending"));
  await fireEvent.press(await s.findByText("Confirm"));
  await s.findByText("Done. You can spend your private XIAN now.");
  expect(mockRun).toHaveBeenCalledWith({
    action: "prepare", password: "secret",
    intent: { op: "deposit", amount: "0", recipient: "", chi: 5600 },
  });
});
it("offers to prepare where a single piece stops a payment, and keeps what was typed", async () => {
  const answer = mockRun.getMockImplementation()!;
  mockRun.mockImplementation(async (cmd) => {
    if (cmd.action === "prepare" && cmd.intent.op === "withdraw") throw Error(PRIVATE_XIAN_ONE_PIECE);
    return answer(cmd);
  });
  const s = await render(<PrivatePaymentsScreen />);
  const secret = async () => fireEvent.changeText(await s.findByLabelText("Private wallet password"), "secret");
  await fireEvent.press(await s.findByText("Withdraw XIAN"));
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "3");
  await fireEvent.changeText(s.getByLabelText("Public XIAN account"), "f".repeat(64));
  await secret();
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText(PRIVATE_XIAN_ONE_PIECE);
  await secret();
  await fireEvent.press(s.getByRole("button", { name: "Prepare for spending" }));
  await fireEvent.press(await s.findByText("Confirm"));
  await s.findByText("Done. You can spend your private XIAN now.");
  expect(s.getByLabelText("Amount in XIAN").props.value).toBe("3");
  expect(s.getByLabelText("Public XIAN account").props.value).toBe("f".repeat(64));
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
  await s.findByText("Check transaction");
  expect(s.queryByText("Review payment")).toBeNull();
  await fireEvent.press(s.getByText("Check transaction"));
  await s.findByText("Failed");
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
    expect(s.getByLabelText("Invoice of the receiver").props.value).toBe(
      invoice,
    ),
  );
  await fireEvent.changeText(s.getByLabelText("Amount in XIAN"), "1");
  await fireEvent.changeText(s.getByLabelText("Private wallet password"), "secret");
  await fireEvent.press(s.getByText("Review payment"));
  await s.findByText(privateXianInvoiceFingerprint(invoice));
  expect(s.queryByText(invoice)).toBeNull();
  await fireEvent.press(s.getByText("Show full invoice"));
  expect(s.getByText(invoice)).toBeTruthy();
  expect(s.getByText("Confirm")).toBeTruthy();
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
});
it("rejects oversized invoices before loading the file and preserves a draft on cancel", async () => {
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await s.findByText("Open invoice file");
  await fireEvent.changeText(
    s.getByLabelText("Invoice of the receiver"),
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
  expect(s.getByLabelText("Invoice of the receiver").props.value).toBe(
    "draft",
  );
});
it("shares the complete receive invoice and shows the same fingerprint as payment review", async () => {
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
  const s = await render(<PrivatePaymentsScreen route={route("receive")} />);
  await fireEvent.changeText(await s.findByLabelText("Private wallet password"), "secret");
  await fireEvent.press(s.getByText("New invoice"));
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
  await fireEvent.press(await s.findByText("Paste invoice"));
  mockState.activeNetworkId = "other";
  await s.rerender(<PrivatePaymentsScreen route={route("send")} />);
  mockState.activeNetworkId = "local";
  await s.rerender(<PrivatePaymentsScreen route={route("send")} />);
  await act(async () => {
    finish(invoice);
  });
  expect(s.getByLabelText("Invoice of the receiver").props.value).toBe("");
});

it("shows a failure as one, and success not", async () => {
  jest.mocked(Clipboard.getStringAsync).mockResolvedValue(invoice);
  mockRun.mockImplementation(async (cmd) => {
    if (cmd.action === "status") return status;
    throw new Error("The node did not answer.");
  });
  const s = await render(<PrivatePaymentsScreen route={route("send")} />);
  await fireEvent.press(await s.findByText("Paste invoice"));
  await s.findByText("Invoice loaded.");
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
  await fireEvent.press(await s.findByText("Paste invoice"));
  mockDeadline.current = Date.now() + left;
  await act(async () => { finish(invoice); });
  expect(s.getByLabelText("Invoice of the receiver").props.value).toBe(expected);
  mockDeadline.current = Infinity;
});
