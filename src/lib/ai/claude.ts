import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';
import { getCredentials } from '@/lib/integrations/store';
import { openaiAvailable, structuredOpenAI } from './openai';

/**
 * Shared AI access. Claude first: a workspace can bring its own key
 * (Integrations → Claude), otherwise the platform key in ANTHROPIC_API_KEY.
 * When Claude is not set up, or fails for account reasons (no credit, bad
 * key, rate limit, outage), structured calls fall back to OpenAI with the
 * platform OPENAI_API_KEY. Pages gate AI features on `aiAvailable`.
 */
export const CLAUDE_MODEL = 'claude-opus-5-5';

export async function getClaude(workspaceId: string): Promise<Anthropic | null> {
  const creds = await getCredentials(workspaceId, 'anthropic');
  const apiKey = creds?.secrets.apiKey || process.env.ANTHROPIC_API_KEY;
  return apiKey ? new Anthropic({ apiKey }) : null;
}

/** Claude specifically (the agent chat needs it). */
export async function claudeAvailable(workspaceId: string): Promise<boolean> {
  return (await getClaude(workspaceId)) !== null;
}

/** Any structured-AI provider (Claude, else OpenAI). */
export async function aiAvailable(workspaceId: string): Promise<boolean> {
  return openaiAvailable() || (await claudeAvailable(workspaceId));
}

export class AiUnavailableError extends Error {
  constructor() { super('AI is not set up. Connect AI in Integrations, or ask your admin to add a platform key.'); }
}

/** Errors that hit every request alike (billing, auth, rate limits, outages), so another provider or a later retry is right. */
export function accountLevelAiError(err: unknown): boolean {
  if (err instanceof AiUnavailableError) return true;
  const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status: unknown }).status) : undefined;
  const msg = err instanceof Error ? err.message : '';
  return status === 401 || status === 403 || status === 429 || (status != null && status >= 500)
    || /credit balance|billing|quota|api key|not set up|overloaded|rate limit/i.test(msg);
}

/** After an account-level Claude failure, skip Claude for a while instead of failing every call first. */
const claudeDownUntil = new Map<string, number>();
const COOLDOWN_MS = 10 * 60_000;

/**
 * One structured call: returns data validated against `schema`. Used for
 * ad copy, insights and anything else that must come back as JSON.
 * Effort defaults to low: these are short writing tasks, not hard reasoning.
 */
export async function generateStructured<S extends z.ZodType>(workspaceId: string, opts: {
  system: string;
  /** Text, or content blocks when images go along with it. */
  prompt: string | Anthropic.Messages.MessageParam['content'];
  schema: S;
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
}): Promise<z.infer<S>> {
  const client = (claudeDownUntil.get(workspaceId) ?? 0) > Date.now() ? null : await getClaude(workspaceId);
  if (client) {
    try {
      const response = await client.messages.parse({
        model: CLAUDE_MODEL,
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.system,
        output_config: { effort: opts.effort ?? 'low', format: zodOutputFormat(opts.schema) },
        messages: [{ role: 'user', content: opts.prompt }],
      });
      if (response.stop_reason === 'refusal') throw new Error('The AI declined this request. Try rewording the brief.');
      if (response.parsed_output == null) throw new Error('The AI response could not be read. Please try again.');
      return response.parsed_output as z.infer<S>;
    } catch (err) {
      if (!accountLevelAiError(err) || !openaiAvailable()) throw err;
      claudeDownUntil.set(workspaceId, Date.now() + COOLDOWN_MS);
      console.warn('[ai] Claude unavailable, using OpenAI:', err instanceof Error ? err.message.slice(0, 160) : err);
    }
  }
  if (!openaiAvailable()) throw new AiUnavailableError();
  return structuredOpenAI(opts);
}
