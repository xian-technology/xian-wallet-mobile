import { beforeEach, expect, it, jest } from "@jest/globals";

const mockSteps: string[] = [];
const mockEnd = jest.fn(async () => { mockSteps.push("sessions ended"); });
jest.mock("../walletconnect", () => ({ endOrphanedSessions: () => mockEnd() }));

import { removeWallet } from "../remove-wallet";

const remove = jest.fn(async () => { mockSteps.push("removed"); });
const controller = { removeWallet: remove } as never;

beforeEach(() => { mockSteps.length = 0; });

it("removes the wallet first and then its connections", async () => {
  await removeWallet(controller);
  expect(mockSteps).toEqual(["removed", "sessions ended"]);
});

it.each([
  ["cannot be told", async () => { throw new Error("relay is away"); }],
  ["take forever", () => new Promise<void>(() => undefined)],
])("does not wait for sites that %s", async (_name, end) => {
  mockEnd.mockImplementationOnce(end);
  await removeWallet(controller);
  expect(mockSteps).toEqual(["removed"]);
});

it("keeps the connections of a wallet that could not be removed", async () => {
  remove.mockImplementationOnce(async () => { throw new Error("storage is busy"); });
  await expect(removeWallet(controller)).rejects.toThrow("storage is busy");
  await removeWallet(null);
  expect(mockSteps).toEqual([]);
});
