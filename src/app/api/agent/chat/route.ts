import Anthropic from '@anthropic-ai/sdk';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { dbConnect } from '@/lib/db';
import { CLAUDE_MODEL, getClaude } from '@/lib/ai/claude';
import { buildSystemPrompt } from '@/lib/agent/prompt';
import { AGENT_TOOLS, TOOL_LABEL, ToolInputError, runTool, type Proposal } from '@/lib/agent/tools';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Agent chat. Streams newline-delimited JSON events to the browser:
 *   {type:'text', text}            a delta of the assistant's answer
 *   {type:'tool', name, label}     a tool is running (for the status line)
 *   {type:'proposal', proposal}    a write the user can approve in the UI
 *   {type:'error', error}          something went wrong; the turn ends
 *   {type:'done'}
 * The tool loop runs here, server-side, with read-only tools; writes only
 * come back as proposals. Capped at MAX_ITERATIONS model calls per turn.
 */
const MAX_ITERATIONS = 8;
const Body = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(8000) })).min(1).max(40),
});

type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Signed out' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== 'user') return Response.json({ error: 'Bad request' }, { status: 400 });

  await dbConnect();
  const client = await getClaude(session.workspaceId);
  if (!client) return Response.json({ error: 'AI is not set up. Connect Claude in Integrations.' }, { status: 409 });
  const system = await buildSystemPrompt(session.workspaceId);
  const messages: BetaMessageParam[] = parsed.data.messages.map((m) => ({ role: m.role, content: m.content }));
  const enc = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: Record<string, unknown>) => controller.enqueue(enc.encode(`${JSON.stringify(e)}\n`));
      try {
        for (let i = 0; i < MAX_ITERATIONS; i++) {
          const stream = client.beta.messages.stream({
            model: CLAUDE_MODEL,
            max_tokens: 16000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            thinking: { type: 'adaptive' },
            output_config: { effort: 'medium' },
            cache_control: { type: 'ephemeral' },
            system,
            tools: AGENT_TOOLS,
            messages,
          }, { signal: req.signal });
          stream.on('text', (delta) => send({ type: 'text', text: delta }));

          let message: Anthropic.Beta.Messages.BetaMessage;
          try {
            message = await stream.finalMessage();
          } catch (err) {
            if (err instanceof Anthropic.APIError || req.signal.aborted) throw err;
            // A tool input that could not be parsed, or a dropped stream: retry the turn once more.
            if (i < MAX_ITERATIONS - 1) continue;
            throw err;
          }

          if (message.stop_reason === 'refusal') { send({ type: 'error', error: 'The assistant declined to answer that. Try rephrasing.' }); break; }
          if (message.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: message.content }); continue; }
          const uses = message.content.filter((b): b is BetaToolUseBlock => b.type === 'tool_use');
          if (!uses.length) break;
          if (message.stop_reason === 'max_tokens') { send({ type: 'error', error: 'The answer was too long and got cut off. Ask a narrower question.' }); break; }

          messages.push({ role: 'assistant', content: message.content });
          for (const u of uses) send({ type: 'tool', name: u.name, label: TOOL_LABEL[u.name] ?? u.name });
          const results: BetaToolResultBlockParam[] = await Promise.all(uses.map(async (u) => {
            try {
              const r = await runTool(session.workspaceId, u.name, u.input);
              if (r.proposal) send({ type: 'proposal', id: u.id, proposal: r.proposal satisfies Proposal });
              return { type: 'tool_result' as const, tool_use_id: u.id, content: JSON.stringify(r.result) };
            } catch (err) {
              const msg = err instanceof ToolInputError ? err.message : 'The tool failed while reading data. Try a different question.';
              if (!(err instanceof ToolInputError)) console.error('[agent.chat] tool', u.name, err);
              return { type: 'tool_result' as const, tool_use_id: u.id, is_error: true, content: msg };
            }
          }));
          messages.push({ role: 'user', content: results });
          if (i === MAX_ITERATIONS - 1) send({ type: 'error', error: 'That took too many steps. Try a more specific question.' });
        }
        send({ type: 'done' });
      } catch (err) {
        if (!req.signal.aborted) {
          console.error('[agent.chat]', err);
          const msg = err instanceof Anthropic.AuthenticationError ? 'The Claude key was rejected. Update it in Integrations.'
            : err instanceof Anthropic.RateLimitError ? 'Claude is rate limited right now. Try again in a minute.'
            : err instanceof Anthropic.APIError ? `Claude returned an error (${err.status ?? 'network'}).`
            : 'Something went wrong while answering.';
          send({ type: 'error', error: msg });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}
