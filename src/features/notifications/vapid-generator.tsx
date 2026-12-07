"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { m } from "@/i18n";
import { generateVapidPair, type VapidPair } from "./vapid";

const t = m.setup.push;

function Line({ name, value, testId }: { name: string; value: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-0.5">
      <p className="font-mono text-small font-semibold">{name}</p>
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 break-all rounded-base border bg-bg p-1 font-mono text-small" data-testid={testId}>
          {value}
        </p>
        <Button
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => setCopied(true));
          }}
        >
          {copied ? t.copied : t.copy}
        </Button>
      </div>
    </div>
  );
}

export function VapidGenerator() {
  const [pair, setPair] = useState<VapidPair | null>(null);
  return (
    <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2.5">
      <div>
        <h2 className="text-title font-semibold">{t.title}</h2>
        <p className="text-muted">{t.body}</p>
      </div>
      {pair ? (
        <>
          <Line key={pair.publicKey} name={t.publicName} value={pair.publicKey} testId="vapid-public" />
          <Line key={pair.privateKey} name={t.privateName} value={pair.privateKey} testId="vapid-private" />
          <p className="text-small text-muted">{t.privateNote}</p>
        </>
      ) : null}
      <div>
        <Button
          variant={pair ? "secondary" : "primary"}
          data-testid="vapid-generate"
          onClick={() => void generateVapidPair().then(setPair)}
        >
          {t.generate}
        </Button>
      </div>
    </div>
  );
}
