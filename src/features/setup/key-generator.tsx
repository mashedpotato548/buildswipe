"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton, CopyLine } from "@/components/ui/copy-line";
import { generateVapidPair } from "@/features/notifications/vapid";
import { m } from "@/i18n";

const t = m.setup;

type Line = { name: string; value: string };

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function EnvLines({ lines }: { lines: Line[] }) {
  const [copied, setCopied] = useState(false);
  const all = lines.map((line) => `${line.name}=${line.value.includes("\\n") ? `"${line.value}"` : line.value}`).join("\n");
  return (
    <>
      {lines.map((line) => (
        <CopyLine key={line.name} label={line.name} value={line.value} testId={`env-${line.name}`} />
      ))}
      <div>
        <CopyButton value={all} copied={copied} onCopied={() => setCopied(true)} label={t.copyAll} />
      </div>
    </>
  );
}

/**
 * Makes, in the deployer's own browser, the secrets this deployment needs:
 * the notification key pair and the application secret. They are shown once
 * and never sent to our server.
 */
export function KeyGenerator({ need }: { need: { push: boolean; secret: boolean } }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const generate = async () => {
    const made: Line[] = [];
    if (need.push) {
      const pair = await generateVapidPair();
      made.push(
        { name: "NEXT_PUBLIC_VAPID_PUBLIC_KEY", value: pair.publicKey },
        { name: "VAPID_PRIVATE_KEY", value: pair.privateKey },
      );
    }
    if (need.secret) made.push({ name: "APP_SECRET", value: randomSecret() });
    made.push({ name: "APP_URL", value: window.location.origin });
    setLines(made);
  };
  return (
    <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2.5">
      <div>
        <h2 className="text-title font-semibold">{t.keys.title}</h2>
        <p className="text-muted">{t.keys.body}</p>
      </div>
      {lines ? (
        <>
          <EnvLines lines={lines} />
          <p className="text-small text-muted">{t.keys.note}</p>
        </>
      ) : null}
      <div>
        <Button variant={lines ? "secondary" : "primary"} data-testid="generate-keys" onClick={() => void generate()}>
          {t.keys.generate}
        </Button>
      </div>
    </div>
  );
}
