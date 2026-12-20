import { act, renderHook } from "@testing-library/react-native";
import { expect, it, jest } from "@jest/globals";
import { useTransactionReview } from "../transaction-review";

jest.mock("../wallet-controller", () => ({ loadUnlockedWalletMaterial: async () => null }));

const pending = { submitted: true, admission: "unknown", finalized: false } as const;

it("allows only one broadcast in flight and ignores a late result after a fresh review", async () => {
  const { result } = await renderHook(() => useTransactionReview({ publicKey: "alice" }, jest.fn()));
  const review = result.current;
  const send = jest.fn(async () => pending);
  await review.submit(send);
  expect(send).not.toHaveBeenCalled();
  await act(async () => {
    review.confirm(review.capture());
    const first = review.submit(send);
    await review.submit(send);
    await first;
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(result.current.pending).toBe(true);
  await act(async () => {
    review.confirm(review.capture());
    const previous = review.submit(send);
    review.confirm(review.capture());
    await previous;
  });
  expect(result.current.pending).toBe(false);
});

it("allows another attempt after a refusal but consumes a review after execution", async () => {
  const { result } = await renderHook(() => useTransactionReview({ publicKey: "alice" }, jest.fn()));
  const review = result.current;
  const send = jest.fn(async () => ({ ...pending, finalized: true }));
  await act(async () => {
    review.confirm(review.capture());
    await review.submit(async () => undefined);
    await review.submit(async () => ({ ...pending, submitted: false }));
    await review.submit(send);
    await review.submit(send);
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(result.current.pending).toBe(false);
});
