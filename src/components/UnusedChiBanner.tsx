import React from "react";

import { formatNumber } from "../lib/format";
import { unusedChiCost, unusedChiWarning } from "../lib/unused-chi";
import { Banner } from "./Banner";
import { Button } from "./Button";

/**
 * In-app banner for a chi limit above what the call needs: half of the unused
 * chi is charged (execution revision 14). Renders nothing without a
 * simulation or when the limit stays within the SDK margin. With
 * `onUseEstimate` (the user chose the limit) it offers the simulated estimate.
 */
export function UnusedChiBanner({
  supplied,
  estimate,
  chiRate,
  onUseEstimate,
}: {
  supplied: number;
  estimate: { estimated: number; supply: number } | null;
  chiRate: number | null;
  onUseEstimate?: () => void;
}) {
  const cost = estimate
    ? unusedChiCost({ supplied, estimated: estimate.estimated, margin: estimate.supply - estimate.estimated })
    : null;
  const warning = cost ? unusedChiWarning(cost, chiRate) : null;
  if (!estimate || !cost || !warning) {
    return null;
  }
  return (
    <Banner
      testID="unused-chi-banner"
      tone={cost.severity === "high" ? "danger" : "warning"}
      action={onUseEstimate && (
        <Button
          title={`Use estimate (${formatNumber(estimate.supply)} chi)`}
          variant="secondary"
          small
          onPress={onUseEstimate}
        />
      )}
    >
      {warning}
    </Banner>
  );
}
