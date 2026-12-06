"use client";

import { useState } from "react";
import { ReasonChoices } from "@/features/deck/decision-sheets";
import type { RejectReason } from "@/features/deck/types";

/** Live reason picker for the /design page. */
export function ReasonChoicesDemo() {
  const [reason, setReason] = useState<RejectReason | undefined>("tooRisky");
  return <ReasonChoices value={reason} onChange={setReason} />;
}
