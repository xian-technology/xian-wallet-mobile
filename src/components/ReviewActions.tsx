import React from "react";
import type { SendOutcome } from "../lib/rpc-client";
import type { useTransactionReview } from "../lib/transaction-review";
import { Banner } from "./Banner";
import { Button } from "./Button";

interface ReviewActionsProps {
  review: ReturnType<typeof useTransactionReview>;
  send: () => Promise<SendOutcome | undefined>;
  edit: () => void;
  title?: string;
}

export function ReviewActions({ review, send, edit, title = "Send transaction" }: ReviewActionsProps) {
  return (
    <>
      {review.pending && <Banner tone="warning">Transaction pending. Check Activity before sending again.</Banner>}
      <Button title={title} variant="sign" disabled={review.pending} onPress={() => review.submit(send)} />
      <Button title="Edit" variant="ghost" onPress={edit} />
    </>
  );
}
