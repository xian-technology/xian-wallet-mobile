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
  /** What leads back: "Cancel" where there is nothing to edit. */
  back?: string;
}

export function ReviewActions({ review, send, edit, title = "Send transaction", back = "Edit" }: ReviewActionsProps) {
  return (
    <>
      {review.pending && <Banner tone="warning">Transaction pending. Check Activity before sending again.</Banner>}
      <Button title={title} variant="sign" disabled={review.pending} onPress={() => review.submit(send)} />
      <Button title={back} variant="ghost" onPress={edit} />
    </>
  );
}
