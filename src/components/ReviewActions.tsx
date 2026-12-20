import React from "react";
import { Text } from "react-native";
import type { SendOutcome } from "../lib/rpc-client";
import type { useTransactionReview } from "../lib/transaction-review";
import { colors } from "../theme/colors";
import { Button } from "./Button";

interface ReviewActionsProps {
  review: ReturnType<typeof useTransactionReview>;
  send: () => Promise<SendOutcome | undefined>;
  edit: () => void;
  title?: string;
}

export function ReviewActions({ review, send, edit, title = "Send Transaction" }: ReviewActionsProps) {
  return (
    <>
      {review.pending && <Text style={{ color: colors.fg }}>Transaction pending. Check Activity before sending again.</Text>}
      <Button title={title} disabled={review.pending} onPress={() => review.submit(send)} />
      <Button title="Edit" variant="ghost" onPress={edit} />
    </>
  );
}
