import React from "react";
import * as Clipboard from "expo-clipboard";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import { PrivatePaymentsScreen } from "../PrivatePaymentsScreen";

const mockRun = jest.fn();
jest.mock("../../lib/private-payments", () => ({
  createPrivatePayments: () => ({ run: mockRun }),
}));
jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => ({
    state: {
      publicKey: "alice",
      activeNetworkId: "local",
      rpcUrl: "http://localhost",
    },
  }),
}));
jest.mock("../../private/PrivateEngine", () => ({ PrivateEngine: () => null }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ shareAsync: jest.fn() }));
jest.mock("expo-clipboard", () => ({ getStringAsync: jest.fn() }));

it("hides spending actions until a validating network is enabled", async () => {
  mockRun.mockResolvedValue({ configured: false, exists: false });
  const screen = await render(<PrivatePaymentsScreen />);
  await screen.findByText("Private XIAN is disabled.");
  expect(screen.queryByText("Review payment")).toBeNull();
  expect(screen.getByText("Verify and enable")).toBeTruthy();
  expect(screen.getByText("Restore offline with this profile")).toBeTruthy();
});
it("requires separate user approval for the public withdrawal destination, exact amount and chi", async () => {
  const recipient = "f".repeat(64);
  mockRun.mockImplementation(async (input) => {
    if (input.action === "status") return { configured: true, exists: true };
    if (input.action === "prepare")
      return {
        review: {
          ...input.intent,
          id: "review",
          height: "26",
          sender: "fee-payer",
          scope: { chain_id: "local", pool_id: "pool" },
        },
      };
    if (input.action === "approve")
      return { receipt: { hash: "receipt", finalized: true } };
    throw Error("unexpected call");
  });
  const screen = await render(<PrivatePaymentsScreen />);
  await screen.findByText("Review payment");
  await fireEvent.press(screen.getByText("Withdraw"));
  // The shared Input component associates native text fields with the visible label.
  await fireEvent.changeText(
    screen.getByLabelText("Private wallet password"),
    "local-password",
  );
  await fireEvent.changeText(
    screen.getByLabelText("Amount in XIAN"),
    "0.00000013",
  );
  await fireEvent.changeText(
    screen.getByLabelText("Public XIAN account"),
    recipient,
  );
  await fireEvent.changeText(
    screen.getByLabelText("Maximum fee budget in chi"),
    "456",
  );
  await fireEvent.press(screen.getByText("Review payment"));
  await screen.findByText(/Maximum chi: 456/);
  expect(mockRun).not.toHaveBeenCalledWith({ action: "approve", id: "review" });
  await fireEvent.press(screen.getByText("Confirm and submit"));
  await waitFor(() =>
    expect(screen.getByText("Finalized · receipt")).toBeTruthy(),
  );
});

it("reopens a pending approved transaction after restart and reports failed execution", async () => {
  let pending = true;
  mockRun.mockImplementation(async (input) => {
    if (input.action === "status")
      return {
        configured: true,
        exists: true,
        pendingHash: pending ? "a".repeat(64) : undefined,
      };
    if (input.action === "resume") {
      pending = false;
      return {
        receipt: { hash: "a".repeat(64), failed: true, finalized: true },
      };
    }
    throw Error("unexpected call");
  });
  const screen = await render(<PrivatePaymentsScreen />);
  await screen.findByText("Check or resubmit approved transaction");
  expect(screen.queryByText("Review payment")).toBeNull();
  await fireEvent.press(
    screen.getByText("Check or resubmit approved transaction"),
  );
  await screen.findByText(/Failed on chain/);
  await screen.findByText("Review payment");
});

it("pastes and displays the full private invoice together with the confirmation", async () => {
  const invoice = "xmi1:" + "a".repeat(12864);
  jest.mocked(Clipboard.getStringAsync).mockResolvedValue(invoice);
  mockRun.mockImplementation(async (input) => {
    if (input.action === "status") return { configured: true, exists: true };
    return { review: { ...input.intent, id: "pay", height: "26", sender: "payer",
      scope: { chain_id: "local", pool_id: "pool" } } };
  });
  const screen = await render(<PrivatePaymentsScreen />);
  await fireEvent.press(await screen.findByText("Pay"));
  await fireEvent.press(screen.getByText("Paste private invoice"));
  await waitFor(() =>
    expect(screen.getByLabelText("Recipient’s private invoice").props.value).toBe(invoice),
  );
  await fireEvent.changeText(screen.getByLabelText("Amount in XIAN"), "1");
  await fireEvent.changeText(screen.getByLabelText("Maximum fee budget in chi"), "450");
  await fireEvent.press(screen.getByText("Review payment"));
  expect(await screen.findByText(invoice)).toBeTruthy();
  expect(screen.getByText("Confirm and submit")).toBeTruthy();
  expect(screen.getByText(/Maximum chi: 450/)).toBeTruthy();
});
