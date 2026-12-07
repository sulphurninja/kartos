# Kartos architecture & conventions

Kartos (by Zaptick) is a growth OS for Indian D2C brands on Shopify: cart recovery
(Shopify + GoKwik), COD confirmation & RTO control, WhatsApp journeys and
campaigns via Zaptick, segments and loyalty, ads analytics, AI creative studio,
competitor tracking, and an agent that proposes moves.

Stack: Next.js 15 App Router (server components + server actions), React 19,
Tailwind v4 (tokens in `src/app/globals.css`), Mongoose 8, jose sessions, vitest.

## Ground rules

1. **No fake data, ever.** No hard-coded numbers, sample customers, or "demo"
   series. When data is missing, render `EmptyState`/`Notice` with the real
   next step (connect Shopify, connect Zaptick, create a journey…).
2. **Every button works.** If an action can't work yet (integration missing),
   disable it and say why, with a link to `/app/integrations`.
3. **Multi-tenant.** Every query filters by `workspaceId` (`ctx.ws` ObjectId).
   Never trust an id from the client without also matching `workspaceId`.
4. **Integrations gate features.** Read credentials with
   `getCredentials(workspaceId, provider)` (`lib/integrations/store.ts`).
   Never read secrets in client components.
5. **Money is INR, numbers are tabular.** Use `formatInr`, `formatCount`
   (`lib/format.ts`) and the `tabular` class.

## Layout of a module

```
src/app/app/<module>/page.tsx      server component: reads + renders
src/app/app/<module>/actions.ts    'use server' mutations
src/app/app/<module>/*.tsx         client islands ('use client') only where needed
src/lib/<module>/*.ts              domain logic ('server-only'), jobs, tests
src/models/*.ts                    Mongoose models
```

### Reads
Pages are `async` server components with `export const dynamic = 'force-dynamic'`.
Start with `const ctx = await requireWorkspace()` (`lib/auth/guard.ts`) which
returns `{ userId, email, workspaceId, role, ws }` and redirects to login.
Call `dbConnect()` (`lib/db.ts`) before model queries if the guard didn't.
Use `.lean()` and pass plain serialisable props to client components
(ISO strings, not Dates; strings, not ObjectIds).

### Mutations
Server actions in `actions.ts`, each shaped like:

```ts
export async function doThing(id: string, fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');   // 'viewer' | 'member' | 'admin' | 'owner'
    // validate input (zod is available), touch only ctx.ws rows
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'thing.done', target, detail);
    revalidatePath('/app/<module>');
    return { ok: true, message: 'Done' };
  });
}
```

`action()` turns thrown errors into `{ ok: false, error }` and lets redirects through.

### Client forms (`components/ui/forms.tsx`)
`ActionForm` (action, confirm, resetOnSuccess, successMessage, refresh),
`SubmitButton`, `ActionButton`, `AutoSwitch`, `Field`, `Input`, `Textarea`,
`Select`, `Switch`, `Dialog` (side sheet or modal; children may be a function
receiving `close`), `CopyField`, `toast()`. Bind ids with
`action.bind(null, id)`.

### UI kit (`components/ui/kit.tsx`, server-safe)
`PageHeader`, `Card`, `Grid`, `StatGrid`/`Stat`, `AreaChart`, `Bars`, `BarList`,
`ShareBar`, `Sparkline`, `Progress`, `Badge`, `Button`, `Kbd`, `Channel`,
`Status`, `Skeleton`, `DataTable` (+ `Pager`), `LinkTabs`, `EmptyState`,
`Notice`, `AgentSuggestion`. Story helpers (`components/ui/story.tsx`): `Hl`,
`Term`, `KeyNumbers`, `Section`, `Panel`, `HowItWorks`, `DropFunnel`, `Details`.
`src/app/app/integrations/` is the reference module. Match it.

Design language (from Zaptick): warm canvas, deep-green brand, 11px uppercase
table headers, 13–14px body, tabular numbers, quiet rings over heavy borders,
skeletons not spinners, empty states of at most three lines with one action.
Copy is plain merchant English: "Abandoned carts", not "checkout entities".

## Data flow

```
Shopify webhooks ─┐                        ┌─> automations (journeys)
GoKwik webhook  ──┼─> ingest ─> emit(event)┼─> COD confirmation
Zaptick webhook ──┘                        └─> loyalty, stats
                       jobs (cron tick) ─> abandon carts, advance runs,
                                           send campaigns, sync ads, …
```

- **Inbound webhooks:** `/api/hooks/[provider]/[token]` resolves the integration
  by token and hands the body to `lib/checkout/gokwik.ts`,
  `lib/messaging/inbound.ts` or `lib/cod/shiprocket.ts` (inside `after()`).
  Shopify keeps its HMAC route at `/api/shopify/webhooks`.
- **Events:** `emit(event)` in `lib/events.ts`. Handlers register in
  `lib/automation/handlers.ts` with `onCommerceEvent()`. Handlers must be
  idempotent; events can repeat.
- **Jobs:** `lib/jobs/index.ts` registry. Triggered by `/api/cron/tick`
  (Bearer `CRON_SECRET`, every minute in production) or in-process when
  `JOBS_INTERNAL=1` (default in dev). Jobs must be safe to run repeatedly and
  bounded (process at most a few hundred items per tick).
- **Messaging:** always go through `sendWhatsApp()` (`lib/messaging/send.ts`).
  It applies quiet hours and frequency caps for marketing sends, logs to
  `MessageLog`, and never throws.
- **AI:** `lib/ai/claude.ts`: `generateStructured()` with a zod schema, or
  `getClaude()` for a raw client. Model `claude-opus-5-5`. Throws
  `AiUnavailableError` when no key is configured; catch it and show a Notice.
- **Settings:** `getSettings(workspaceId)` and `updateSettings()`
  (`lib/settings.ts`). Defaults live in `models/Workspace.ts`.
- **Segments:** `compileSegment()` (`lib/segments/compile.ts`) turns rules into a
  Customer filter. Campaigns, ads audiences and the agent all use it.
- **Audit:** user-visible changes call `audit()` (`lib/audit.ts`).

## Cross-module contracts

These signatures are shared. Change one only by also updating every caller.

| Function | File | Owner |
|---|---|---|
| `upsertShopifyCheckout`, `closeCheckoutForOrder` | `lib/checkout/ingest.ts` | Convert |
| `markAbandonedCheckouts` | `lib/checkout/abandon.ts` | Convert |
| `handleGokwikWebhook` | `lib/checkout/gokwik.ts` | Convert |
| `applyCodReply`, `markCodPending` | `lib/cod/confirm.ts` | Convert |
| `expireUnconfirmedCod` | `lib/cod/jobs.ts` | Convert |
| `handleShiprocketWebhook` | `lib/cod/shiprocket.ts` | Convert |
| `createShopifyDiscount` | `lib/offers/shopify.ts` | Convert |
| `advanceDueRuns`, `enqueueScheduledTriggers` | `lib/automation/engine.ts` | Engage |
| event handlers | `lib/automation/handlers.ts` | Engage |
| `installPreset` | `lib/automation/presets.ts` | Engage |
| `sendDueCampaigns` | `lib/campaigns/sender.ts` | Engage |
| `handleZaptickWebhook` | `lib/messaging/inbound.ts` | Engage |
| `syncAllAdAccounts` | `lib/ads/meta.ts` | Acquire |
| `pollCreativeJobs` | `lib/studio/jobs.ts` | Acquire |
| `checkAllCompetitors` | `lib/competitors/tracker.ts` | Acquire |

## Environment

See `.env.example`. Required in production: `APP_URL`, `MONGODB_URI`,
`SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SHOPIFY_API_KEY`,
`SHOPIFY_API_SECRET`, `CRON_SECRET`. Optional: `ANTHROPIC_API_KEY` (fallback
when a workspace hasn't added its own), `ZAPTICK_BASE_URL`, `JOBS_INTERNAL`.

## Checks

`npx tsc --noEmit`, `npx vitest run`, `npx next build`.
