"use client";

import { useState } from "react";
import { Bell, BellOff, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "@/components/ui/status";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { formatClockMinutes, parseClock } from "./plan";
import { usePush } from "./use-push";

export type Prefs = { push: boolean; quietStart: number | null; quietEnd: number | null; timeZone: string };

const t = m.settings.notifications;

/**
 * The activation screen (PROMPT_MVP §6.11): one clear state at a time, and
 * the permission prompt only after a tap on "Enable notifications".
 */
export function NotificationSettings({ vapidPublicKey, initial }: { vapidPublicKey: string | null; initial: Prefs }) {
  const { state, busy, enable, disable } = usePush(vapidPublicKey);
  const [testResult, setTestResult] = useState<"sent" | "held" | null>(null);
  const [testing, setTesting] = useState(false);

  const sendTest = async () => {
    setTesting(true);
    const result = await api<{ sent: number }>("POST", "/api/me/push-test");
    setTestResult(result.ok && result.sent > 0 ? "sent" : "held");
    setTesting(false);
  };

  return (
    <div className="flex flex-col gap-2 rounded-base border bg-surface p-2.5" data-testid="push-panel" data-push={state.status}>
      <div>
        <h2 className="text-title font-semibold">{t.title}</h2>
        <p className="text-muted">{t.body}</p>
      </div>

      {state.status === "checking" ? <Skeleton className="h-6" /> : null}

      {state.status === "iosNeedsInstall" ? (
        <div className="flex flex-col gap-1" data-testid="push-ios">
          <Status tone="caution">{t.ios.title}</Status>
          <p className="text-muted">{t.ios.body}</p>
          <ol className="flex flex-col gap-0.5">
            {t.ios.steps.map((step, index) => (
              <li key={step} className="flex items-center gap-1">
                <span className="w-2 shrink-0 text-small text-muted tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1">{step}</span>
                {index === 1 ? <Share aria-hidden size={20} className="shrink-0 text-muted" /> : null}
                {index === 2 ? <SquarePlus aria-hidden size={20} className="shrink-0 text-muted" /> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {state.status === "unsupported" ? <Status tone="neutral">{t.unsupported}</Status> : null}
      {state.status === "notConfigured" ? <Status tone="neutral">{t.notConfigured}</Status> : null}

      {state.status === "denied" ? (
        <div className="flex flex-col gap-0.5" data-testid="push-denied">
          <Status tone="negative">{t.denied.title}</Status>
          <p className="text-muted">{t.denied.body}</p>
        </div>
      ) : null}

      {state.status === "off" ? (
        <div className="flex flex-col gap-1">
          {state.failed ? (
            <p role="alert">
              <Status tone="negative">{t.failed}</Status>
            </p>
          ) : null}
          <Button variant="primary" disabled={busy} onClick={enable} data-testid="push-enable">
            <Bell aria-hidden size={20} />
            {busy ? t.enabling : t.enable}
          </Button>
        </div>
      ) : null}

      {state.status === "on" ? (
        <div className="flex flex-col gap-1.5">
          <Status tone="positive">{t.on}</Status>
          <div className="flex flex-wrap items-center gap-1">
            <Button disabled={testing} onClick={sendTest} data-testid="push-test">
              {t.test}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={disable} data-testid="push-disable">
              <BellOff aria-hidden size={20} />
              {t.turnOff}
            </Button>
          </div>
          {testResult ? (
            <p role="status" className="text-small text-muted" data-testid="push-test-result">
              {testResult === "sent" ? t.testSent : t.testHeld}
            </p>
          ) : null}
        </div>
      ) : null}

      <QuietHours initial={initial} />
    </div>
  );
}

/** Pause everything, or only at night. Saved for the person, on all their devices. */
function QuietHours({ initial }: { initial: Prefs }) {
  const [push, setPush] = useState(initial.push);
  const [quiet, setQuiet] = useState(initial.quietStart !== null && initial.quietEnd !== null);
  const [from, setFrom] = useState(formatClockMinutes(initial.quietStart ?? 22 * 60));
  const [to, setTo] = useState(formatClockMinutes(initial.quietEnd ?? 7 * 60));
  const [saved, setSaved] = useState<"saved" | "error" | null>(null);

  // The device's own time zone: "22:00" means 22:00 where the person is.
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || initial.timeZone;

  const save = async (next: { push: boolean; quiet: boolean; from: string; to: string }) => {
    const start = parseClock(next.from);
    const end = parseClock(next.to);
    if (next.quiet && (start === null || end === null)) return;
    const result = await api("PUT", "/api/me/notifications", {
      push: next.push,
      quietStart: next.quiet ? start : null,
      quietEnd: next.quiet ? end : null,
      timeZone: zone(),
    });
    setSaved(result.ok ? "saved" : "error");
  };

  const change = (patch: Partial<{ push: boolean; quiet: boolean; from: string; to: string }>) => {
    const next = { push, quiet, from, to, ...patch };
    setPush(next.push);
    setQuiet(next.quiet);
    setFrom(next.from);
    setTo(next.to);
    setSaved(null);
    void save(next);
  };

  return (
    <div className="flex flex-col gap-1.5 border-t pt-2">
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          className="size-2.5 accent-text"
          checked={push}
          data-testid="push-master"
          onChange={(event) => change({ push: event.target.checked })}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t.master}</span>
          {push ? null : <span className="block text-small text-muted">{t.masterOff}</span>}
        </span>
      </label>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          className="size-2.5 accent-text"
          checked={quiet}
          disabled={!push}
          data-testid="quiet-toggle"
          onChange={(event) => change({ quiet: event.target.checked })}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{m.settings.quiet.title}</span>
          <span className="block text-small text-muted">{m.settings.quiet.body}</span>
        </span>
      </label>
      {quiet && push ? (
        <div className="grid grid-cols-2 gap-1">
          <Field label={m.settings.quiet.from}>
            <Input type="time" value={from} data-testid="quiet-from" onChange={(event) => change({ from: event.target.value })} />
          </Field>
          <Field label={m.settings.quiet.to}>
            <Input type="time" value={to} data-testid="quiet-to" onChange={(event) => change({ to: event.target.value })} />
          </Field>
        </div>
      ) : null}
      {saved ? (
        <p role="status" className="text-small text-muted" data-testid="prefs-saved">
          {saved === "saved" ? m.settings.quiet.saved : m.team.errors.generic}
        </p>
      ) : null}
    </div>
  );
}
