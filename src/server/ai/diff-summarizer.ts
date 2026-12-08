import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { readSummary, SUMMARY_SYSTEM, summarySchema, summaryUserMessage, type DiffFile } from "@/features/deck/summary";
import { aiConfig, type AiConfig } from "../env";

/**
 * Writes the "What changes" bullets of a card from the real diff of the pull
 * request, with Anthropic's API and OUR key (PROMPT_MVP §5, §6.9). `null`
 * means "no summary this time": the card then shows plain facts counted from
 * the diff, so a card is never blocked by the AI.
 */
export type DiffSummarizer = {
  summarize(input: { title: string; files: readonly DiffFile[] }): Promise<string[] | null>;
};

export function createDiffSummarizer(config: AiConfig, fetchImpl?: typeof fetch): DiffSummarizer {
  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    // Three short lines; a person is waiting for "Send to the CTO" to answer.
    timeout: 25_000,
    maxRetries: 0,
  });
  return {
    async summarize(input) {
      try {
        const response = await client.messages.parse({
          model: config.model,
          max_tokens: 600,
          system: SUMMARY_SYSTEM,
          messages: [{ role: "user", content: summaryUserMessage(input) }],
          output_config: { effort: "low", format: zodOutputFormat(summarySchema) },
        });
        if (response.stop_reason !== "end_turn") return null;
        return readSummary(response.parsed_output);
      } catch (error) {
        // The status only: never the diff, never the key.
        const detail = error instanceof Anthropic.APIError ? `status ${error.status ?? "none"}` : error instanceof Error ? error.name : "unknown";
        console.error("[ai] card summary not written:", detail);
        return null;
      }
    },
  };
}

let cached: { key: string; summarizer: DiffSummarizer } | null = null;

/** The summarizer for this deployment, or `null` when no key is set. */
export function getDiffSummarizer(): DiffSummarizer | null {
  const config = aiConfig();
  if (!config) return null;
  const key = `${config.model}|${config.baseUrl ?? ""}|${config.apiKey.length}`;
  if (!cached || cached.key !== key) cached = { key, summarizer: createDiffSummarizer(config) };
  return cached.summarizer;
}
