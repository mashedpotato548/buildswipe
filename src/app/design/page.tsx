import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUp, Clock } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Dotted } from "@/components/ui/dot";
import { SheetPreview } from "@/components/ui/sheet";
import { Status } from "@/components/ui/status";
import { contrastRatio } from "@/design/contrast";
import {
  colorTokens,
  fontWeights,
  shape,
  typeScale,
  type ColorToken,
  type ThemeName,
} from "@/design/tokens";
import { CardFace } from "@/features/deck/card-face";
import { CardSkeleton, EmptyDeck } from "@/features/deck/deck-pieces";
import { FileList } from "@/features/deck/decision-sheets";
import { getSampleCards } from "@/features/demo/sample-cards";
import { m } from "@/i18n";
import { ReasonChoicesDemo } from "./demos";

export const metadata: Metadata = { title: m.design.title };

// A fixed clock so this page is identical on every load.
const NOW = Date.UTC(2026, 0, 15, 10, 0, 0);
const cards = getSampleCards(NOW);
const cleanCard = cards[0];
const riskyCard = cards[2];

const tokenNames = Object.keys(colorTokens) as ColorToken[];
const swatchClass: Record<ColorToken, string> = {
  bg: "bg-bg",
  surface: "bg-surface",
  line: "bg-line",
  text: "bg-text",
  muted: "bg-muted",
  positive: "bg-positive",
  negative: "bg-negative",
  caution: "bg-caution",
};

/**
 * The design system on one page (PROMPT_MVP §5.2): every token and every
 * component, in light and in dark. Nothing here is special-cased: it renders
 * the same components the product uses.
 */
export default function DesignPage() {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-2 py-3">
      <header className="flex flex-col gap-1">
        <h1 className="text-display font-semibold">{m.design.title}</h1>
        <p className="max-w-card text-muted">{m.design.intro}</p>
        <div>
          <Link href="/deck" className={buttonClass("primary", "sm")}>
            {m.design.openDeck}
            <ArrowRight aria-hidden size={16} className="rtl:rotate-180" />
          </Link>
        </div>
      </header>
      <div className="grid gap-2 lg:grid-cols-2">
        <Theme name="light" />
        <Theme name="dark" />
      </div>
    </main>
  );
}

function Theme({ name }: { name: ThemeName }) {
  return (
    <section
      data-theme={name}
      data-testid={`theme-${name}`}
      aria-label={m.design[name]}
      className="flex min-w-0 flex-col gap-4 rounded-base border bg-bg p-2 text-text sm:p-3"
    >
      <h2 className="text-title font-semibold">{m.design[name]}</h2>

      <Block title={m.design.sections.colour}>
        <ul className="flex flex-col">
          {tokenNames.map((token) => {
            const hex = colorTokens[token][name];
            const carriesText = !["bg", "surface", "line"].includes(token);
            const onBg = contrastRatio(hex, colorTokens.bg[name]);
            return (
              <li key={token} className="flex items-center gap-1.5 border-b py-1 last:border-b-0">
                <span
                  aria-hidden
                  className={`size-5 shrink-0 rounded-base border ${swatchClass[token]}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{token}</span>
                  <span className="block truncate text-small text-muted">
                    {colorTokens[token].usage}
                  </span>
                </span>
                <span className="shrink-0 text-end font-mono text-small">
                  <span className="block">{hex}</span>
                  <span className="block text-muted">
                    {carriesText ? m.design.contrast(onBg.toFixed(1)) : "\u00a0"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </Block>

      <Block title={m.design.sections.type}>
        <div className="flex flex-col gap-1.5">
          <p className="text-display font-semibold">Merge with a swipe</p>
          <p className="text-title font-semibold">Export the customer list as CSV</p>
          <p className="text-body">Adds an Export CSV button to the Customers page.</p>
          <p className="text-body font-semibold">One action per screen</p>
          <p className="text-small text-muted">
            <Dotted items={["Sara Bennani", "12 min ago"]} />
          </p>
          <p className="font-mono text-small">src/app/customers/page.tsx +18 −3</p>
          <p className="text-small text-muted">
            <Dotted
              items={[
                "Instrument Sans, JetBrains Mono",
                `${Object.values(typeScale)
                  .map((t) => t.sizePx)
                  .join(", ")} px`,
                `weights ${Object.values(fontWeights).join(", ")}`,
              ]}
            />
          </p>
        </div>
      </Block>

      <Block title={m.design.sections.shape}>
        <div className="flex items-center gap-2">
          <div className="size-8 shrink-0 rounded-base border bg-surface" />
          <p className="text-small text-muted">
            <Dotted
              items={[
                `${shape.radiusPx} px radius`,
                `${shape.borderPx} px border`,
                `${shape.gridPx} px grid`,
                `${shape.iconStroke} icon stroke`,
                "no shadow at rest",
              ]}
            />
          </p>
        </div>
      </Block>

      <Block title={m.design.sections.buttons}>
        <div className="flex flex-col gap-1.5">
          <div className="grid max-w-card grid-cols-3 gap-1">
            <Button className="px-1">
              <ArrowLeft aria-hidden size={16} className="text-muted" />
              {m.deck.actions.reject}
            </Button>
            <Button className="px-1">
              <ArrowUp aria-hidden size={16} className="text-muted" />
              {m.deck.actions.changesShort}
            </Button>
            <Button variant="primary" className="px-1">
              {m.deck.actions.merge}
              <ArrowRight aria-hidden size={16} />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="primary" size="sm">
              Primary
            </Button>
            <Button size="sm">Secondary</Button>
            <Button variant="quiet" size="sm">
              <Clock aria-hidden size={16} />
              {m.deck.actions.later}
            </Button>
            <Button size="sm" disabled>
              Disabled
            </Button>
          </div>
        </div>
      </Block>

      <Block title={m.design.sections.status}>
        <div className="flex flex-wrap gap-x-2 gap-y-1">
          <Status tone="positive">{m.qa.result.passed}</Status>
          <Status tone="negative">{m.qa.result.failed}</Status>
          <Status tone="caution">{m.qa.result.blocked}</Status>
          <Status tone="neutral">{m.card.checksState.pending}</Status>
        </div>
      </Block>

      <Block title={m.design.sections.card}>
        <div className="flex flex-col gap-2">
          <div className="h-59 w-full max-w-card rounded-base border bg-surface">
            <CardFace card={cleanCard} now={NOW} interactive={false} />
          </div>
          <div className="h-59 w-full max-w-card rounded-base border bg-surface">
            <CardFace card={riskyCard} now={NOW} interactive={false} />
          </div>
        </div>
      </Block>

      <Block title={m.design.sections.skeleton}>
        <div className="h-59 w-full max-w-card">
          <CardSkeleton />
        </div>
      </Block>

      <Block title={m.design.sections.sheet}>
        <div className="flex flex-col gap-2">
          <SheetPreview title={m.reject.title} description={m.reject.body}>
            <ReasonChoicesDemo />
          </SheetPreview>
          <SheetPreview title={m.card.changedFiles}>
            <FileList files={cleanCard.files} />
          </SheetPreview>
        </div>
      </Block>

      <Block title={m.design.sections.empty}>
        <div className="h-30 w-full max-w-card rounded-base border">
          <EmptyDeck snoozedCount={0} />
        </div>
      </Block>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-small text-muted">{title}</h3>
      {children}
    </div>
  );
}
