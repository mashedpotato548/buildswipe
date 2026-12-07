"use client";

import { useState } from "react";
import { m } from "@/i18n";
import { Button } from "./button";

/** A value to copy somewhere else: a command, a name, a line of configuration. */
export function CopyLine({ label, value, testId }: { label?: string; value: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-0.5">
      {label ? <p className="font-mono text-small font-semibold">{label}</p> : null}
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 break-all rounded-base border bg-bg p-1 font-mono text-small" data-testid={testId}>
          {value}
        </p>
        <CopyButton value={value} copied={copied} onCopied={() => setCopied(true)} />
      </div>
    </div>
  );
}

export function CopyButton({
  value,
  copied,
  onCopied,
  label,
}: {
  value: string;
  copied: boolean;
  onCopied: () => void;
  label?: string;
}) {
  return (
    <Button
      size="sm"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(onCopied);
      }}
    >
      {copied ? m.setup.copied : (label ?? m.setup.copy)}
    </Button>
  );
}
