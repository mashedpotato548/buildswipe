import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { draftSchema, readDraft, type Answer, type Draft, type Spec } from "@/features/requests/spec";
import { SPEC_SYSTEM, specUserMessage } from "@/features/requests/spec-prompt";
import { aiConfig, type AiConfig } from "../env";

/**
 * Writes a request sheet from a Requester's words with Anthropic's API and
 * OUR key (PROMPT_MVP §5). `null` means "no sheet this time" (the service is
 * down, the model declined, the answer was unusable): the Requester then
 * writes the sheet by hand, so a request is never blocked by the AI.
 */
export type SpecWriter = {
  write(input: { text: string; repository: string; current: Spec | null; answers: Answer[] }): Promise<Draft | null>;
};

export function createSpecWriter(config: AiConfig, fetchImpl?: typeof fetch): SpecWriter {
  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    // A request sheet is short; the person is waiting in front of the screen.
    timeout: 40_000,
    maxRetries: 1,
  });
  return {
    async write(input) {
      try {
        const response = await client.messages.parse({
          model: config.model,
          max_tokens: 4_000,
          system: SPEC_SYSTEM,
          messages: [{ role: "user", content: specUserMessage(input) }],
          output_config: { effort: "low", format: zodOutputFormat(draftSchema) },
        });
        if (response.stop_reason !== "end_turn") return null;
        return readDraft(response.parsed_output);
      } catch (error) {
        // The status only: never the prompt, never the key.
        const detail = error instanceof Anthropic.APIError ? `status ${error.status ?? "none"}` : error instanceof Error ? error.name : "unknown";
        console.error("[ai] request sheet not written:", detail);
        return null;
      }
    },
  };
}

let cached: { key: string; writer: SpecWriter } | null = null;

/** The writer for this deployment, or `null` when no key is set. */
export function getSpecWriter(): SpecWriter | null {
  const config = aiConfig();
  if (!config) return null;
  const key = `${config.model}|${config.baseUrl ?? ""}|${config.apiKey.length}`;
  if (!cached || cached.key !== key) cached = { key, writer: createSpecWriter(config) };
  return cached.writer;
}
