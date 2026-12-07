import mongoose from 'mongoose';
import { AlertTriangle, Download, Loader2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { openaiAvailable } from '@/lib/ai/openai';
import { aiAvailable } from '@/lib/ai/claude';
import { getCredentials } from '@/lib/integrations/store';
import { getSettings } from '@/lib/settings';
import { overlap } from '@/lib/competitors/match';
import { formatInr } from '@/lib/format';
import { ANGLES, CHANNELS, LANGS, asAngle, asChannel, asLang, parseSource } from '@/lib/studio/prompt';
import Product from '@/models/Product';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import CompetitorAd from '@/models/CompetitorAd';
import { daysRunning } from '@/lib/competitors/adlibrary/parse';
import AdInsight from '@/models/AdInsight';
import AdCreative from '@/models/AdCreative';
import Creative, { type CopyVariant, type ICreative } from '@/models/Creative';
import { Badge, Card, EmptyState, LinkTabs, PageHeader, Pager } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { Composer, type Prefill } from './Composer';
import { AutoRefresh, BrandVoiceForm, CopyText } from './StudioClient';
import { deleteCreative } from './actions';

export const metadata = { title: 'Studio' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 24;
const label = (list: ReadonlyArray<{ id: string; label: string }>, id?: string) => list.find((x) => x.id === id)?.label ?? id;
const when = (d: Date) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

type Sp = { product?: string; angle?: string; channel?: string; language?: string; mode?: string; from?: string; competitor?: string; kind?: string; page?: string };

function bestProduct(products: Array<{ productId: string; title: string; productType?: string }>, title: string, productType?: string) {
  let best: { id: string; score: number } | null = null;
  for (const p of products) {
    let score = overlap(p.title, title);
    if (productType && p.productType && p.productType.toLowerCase() === productType.toLowerCase()) score += 0.15;
    if (score >= 0.2 && (!best || score > best.score)) best = { id: p.productId, score };
  }
  return best?.id;
}

function variantText(v: CopyVariant): string {
  return [
    v.primaryText, v.headline && `Headline: ${v.headline}`, v.description && `Description: ${v.description}`,
    v.message, v.bullets?.map((b) => `• ${b}`).join('\n'), v.cta && `CTA: ${v.cta}`,
  ].filter(Boolean).join('\n\n');
}

export default async function StudioPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const editable = canEdit(ctx.role);
  const kind = (['copy', 'image', 'video'] as const).find((k) => k === sp.kind);
  const page = Math.max(1, Number(sp.page) || 1);

  const [products, competitors, settings, claudeReady, hf] = await Promise.all([
    Product.find({ workspaceId: ctx.ws, status: { $ne: 'archived' } }).sort({ updatedAt: -1 }).limit(300).select('productId title image price productType').lean(),
    Competitor.find({ workspaceId: ctx.ws }).select('name').sort({ name: 1 }).lean(),
    getSettings(ctx.workspaceId),
    aiAvailable(ctx.workspaceId),
    getCredentials(ctx.workspaceId, 'higgsfield'),
  ]);
  const higgsfieldReady = !!hf?.secrets.apiKey;

  // Prefill from ?product, ?angle, ?channel, ?language, ?from=ad:<id>|event:<id>, ?competitor.
  const prefill: Prefill = {
    mode: sp.mode === 'image' || sp.mode === 'video' ? sp.mode : undefined,
    angle: asAngle(sp.angle),
    channel: asChannel(sp.channel),
    language: asLang(sp.language),
    productId: sp.product && products.some((p) => p.productId === sp.product) ? sp.product : undefined,
    competitorId: sp.competitor && competitors.some((c) => String(c._id) === sp.competitor) ? sp.competitor : undefined,
  };
  const source = parseSource(sp.from);
  if (source?.type === 'ad') {
    const [ins, cr] = await Promise.all([
      AdInsight.findOne({ workspaceId: ctx.ws, adId: source.id }).sort({ date: -1 }).select('adName').lean(),
      AdCreative.findOne({ workspaceId: ctx.ws, adId: source.id }).select('title body').lean(),
    ]);
    if (ins || cr) {
      const name = ins?.adName ?? source.id;
      prefill.source = sp.from;
      prefill.sourceLabel = `Fresh variant of fatigued ad “${name}”`;
      prefill.productId ??= bestProduct(products, [name, cr?.title].filter(Boolean).join(' '));
    }
  } else if (source?.type === 'event' && mongoose.isValidObjectId(source.id)) {
    const ev = await CompetitorEvent.findOne({ _id: source.id, workspaceId: ctx.ws }).lean();
    const comp = ev && competitors.find((c) => String(c._id) === String(ev.competitorId));
    if (ev && comp) {
      prefill.source = sp.from;
      prefill.competitorId = String(comp._id);
      prefill.sourceLabel = `Countering ${comp.name}`;
      const price = (n?: number) => (n != null ? formatInr(n) : '');
      prefill.competitorNote = {
        price_drop: `They cut the price of “${ev.title}” from ${price(ev.before)} to ${price(ev.after)}.`,
        price_increase: `They raised the price of “${ev.title}” from ${price(ev.before)} to ${price(ev.after)}.`,
        sale_started: `They put “${ev.title}” on sale at ${price(ev.after)} (was ${price(ev.before)}).`,
        sale_ended: `Their sale on “${ev.title}” ended; it is back to ${price(ev.after)}.`,
        new_product: `They launched “${ev.title}” at ${price(ev.after)}.`,
        out_of_stock: `Their “${ev.title}” is sold out.`,
        back_in_stock: `Their “${ev.title}” is back in stock.`,
        removed: `They stopped selling “${ev.title}”.`,
      }[ev.kind];
      prefill.productId ??= bestProduct(products, ev.title, ev.productType);
    }
  } else if (source?.type === 'cad' && mongoose.isValidObjectId(source.id)) {
    // "Make our version" of a competitor's Meta ad: same insight, our own execution.
    const ad = await CompetitorAd.findOne({ _id: source.id, workspaceId: ctx.ws }).lean();
    const comp = ad && competitors.find((c) => String(c._id) === String(ad.competitorId));
    if (ad && comp) {
      const an = ad.analysis;
      const days = daysRunning(ad.startedAt, ad.endedAt ?? undefined);
      prefill.source = sp.from;
      prefill.competitorId = String(comp._id);
      prefill.sourceLabel = `Our version of ${comp.name}’s ${days >= 30 ? 'winning ' : ''}ad`;
      prefill.mode ??= ad.format === 'VIDEO' ? 'video' : undefined;
      const angle = an?.angle === 'offer' || an?.angle === 'social_proof' || an?.angle === 'problem_solution' ? an.angle
        : an?.angle === 'ugc_testimonial' ? 'social_proof' : an?.angle === 'festive_seasonal' ? 'occasion' : an ? 'benefit' : undefined;
      prefill.angle ??= asAngle(angle);
      prefill.competitorNote = [
        `A competitor ad that has run ${days} days${ad.variants > 1 ? ` in ${ad.variants} variants` : ''}${days >= 30 ? ', so it is likely profitable' : ''}.`,
        an ? `Hook: “${an.hook}”. Angle: ${an.angle.replace(/_/g, ' ')}.${an.offer.text ? ` Offer: ${an.offer.text}.` : ''} Why it works: ${an.whyItWorks}` : `Their copy: ${(ad.body ?? ad.title ?? '').slice(0, 300)}`,
        'Use the same insight with our own product, voice and proof. Do not copy their wording.',
      ].join(' ').slice(0, 790);
      prefill.productId ??= bestProduct(products, [an?.product, ad.title, ad.body?.slice(0, 120)].filter(Boolean).join(' '));
    }
  }

  const filter = { workspaceId: ctx.ws, ...(kind ? { kind } : {}) };
  const [creatives, total, pendingCount] = await Promise.all([
    Creative.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean<ICreative[]>(),
    Creative.countDocuments(filter),
    Creative.countDocuments({ workspaceId: ctx.ws, status: { $in: ['queued', 'generating'] } }),
  ]);

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ kind, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return `/app/studio${s ? `?${s}` : ''}`;
  };
  const brand = settings.brand;

  return (
    <div className="flex flex-col gap-8">
      <AutoRefresh active={pendingCount > 0} />
      <PageHeader
        icon={G.Spark}
        title="Studio"
        description="Ad copy, WhatsApp messages, product images and short videos for your products, in your brand’s voice. Everything you make is saved below."
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Composer
          products={products.map((p) => ({ id: p.productId, title: p.title, image: p.image, price: p.price }))}
          competitors={competitors.map((c) => ({ id: String(c._id), name: c.name }))}
          prefill={prefill}
          claudeReady={claudeReady}
          imageReady={openaiAvailable() || higgsfieldReady}
          videoReady={higgsfieldReady}
          editable={editable}
        />
        <Card title="Brand voice" action={<BrandVoiceForm voice={brand.voice} audience={brand.audience} usp={brand.usp} editable={editable} />}>
          {brand.voice || brand.audience || brand.usp ? (
            <dl className="flex flex-col gap-3 text-[13px]">
              {brand.voice && <div><dt className="text-[12px] text-ink-3">Voice</dt><dd className="mt-0.5 leading-snug">{brand.voice}</dd></div>}
              {brand.audience && <div><dt className="text-[12px] text-ink-3">Audience</dt><dd className="mt-0.5 leading-snug">{brand.audience}</dd></div>}
              {brand.usp && <div><dt className="text-[12px] text-ink-3">Different because</dt><dd className="mt-0.5 leading-snug">{brand.usp}</dd></div>}
            </dl>
          ) : (
            <p className="text-[13px] leading-relaxed text-ink-3">Tell Studio how your brand sounds and who it talks to. Without it, copy comes out generic.</p>
          )}
        </Card>
      </div>

      <section className="rise rise-2">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em]">Gallery</h2>
          {pendingCount > 0 && <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-3"><Loader2 className="size-3.5 animate-spin" />{pendingCount} generating</span>}
        </div>
        <LinkTabs active={kind ?? 'all'} items={[
          { id: 'all', label: 'All', href: href({ kind: undefined, page: undefined }) },
          { id: 'copy', label: 'Copy', href: href({ kind: 'copy', page: undefined }) },
          { id: 'image', label: 'Images', href: href({ kind: 'image', page: undefined }) },
          { id: 'video', label: 'Videos', href: href({ kind: 'video', page: undefined }) },
        ]} />
        {creatives.length === 0 ? (
          <div className="mt-4 rounded-xl bg-surface shadow-card ring-1 ring-line">
            <EmptyState icon={G.Spark} compact title={kind ? `No ${kind === 'copy' ? 'copy' : `${kind}s`} yet` : 'Nothing made yet'} body="Pick a product and an angle above. What you generate is kept here to copy, download or delete." />
          </div>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {creatives.map((c) => <CreativeCard key={String(c._id)} c={c} editable={editable} />)}
          </div>
        )}
        <div className="mt-3 overflow-hidden rounded-xl">
          <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(p) => href({ page: String(p) })} />
        </div>
      </section>
    </div>
  );
}

function CreativeCard({ c, editable }: { c: ICreative; editable: boolean }) {
  const id = String(c._id);
  const pending = c.status === 'queued' || c.status === 'generating';
  const expired = c.expiresAt && new Date(c.expiresAt).getTime() < Date.now();
  const meta = [
    c.kind === 'copy' ? label(CHANNELS, c.channel) : c.format,
    c.kind === 'copy' ? label(LANGS, c.language) : undefined,
    label(ANGLES, c.angle),
  ].filter(Boolean).join(' · ');

  return (
    <article className="flex flex-col overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line">
      <header className="flex items-start gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold">{c.productTitle ?? (c.kind === 'copy' ? c.brief.slice(0, 60) : 'Custom scene')}</p>
          <p className="truncate text-[12px] text-ink-3">{meta}</p>
        </div>
        <Badge tone={c.kind === 'copy' ? 'brand' : c.kind === 'image' ? 'info' : 'neutral'}>{c.kind === 'copy' ? 'Copy' : c.kind === 'image' ? 'Image' : 'Video'}</Badge>
      </header>

      <div className="flex-1">
        {c.kind === 'copy' && (
          <ol className="divide-y divide-line">
            {(c.output?.variants ?? []).map((v, i) => (
              <li key={i} className="px-4 py-3 text-[13px]">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">{v.label || `Variant ${i + 1}`}</span>
                  <CopyText text={variantText(v)} />
                </div>
                {v.primaryText && <p className="whitespace-pre-line leading-relaxed">{v.primaryText}</p>}
                {v.message && <p className="whitespace-pre-line leading-relaxed">{v.message}</p>}
                {v.headline && <p className="mt-1.5 font-semibold">{v.headline}</p>}
                {v.description && <p className="text-ink-2">{v.description}</p>}
                {v.bullets && <ul className="mt-1 list-disc space-y-0.5 pl-4">{v.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>}
                {v.cta && <p className="mt-1.5"><span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[12px] ring-1 ring-line">{v.cta}</span></p>}
              </li>
            ))}
          </ol>
        )}

        {c.kind !== 'copy' && (
          <div className="p-4">
            {pending && (
              <div className="grid aspect-square w-full animate-pulse place-items-center rounded-lg bg-surface-2 text-[12.5px] text-ink-3">
                <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" />Generating{c.kind === 'video' ? ' (a few minutes)' : ''}</span>
              </div>
            )}
            {c.status === 'failed' && (
              <div className="flex items-start gap-2 rounded-lg bg-danger-bg px-3 py-2.5 text-[12.5px] text-danger">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{c.error ?? 'Generation failed.'}</span>
              </div>
            )}
            {c.status !== 'failed' && !pending && (c.output?.urls?.length ?? 0) > 0 && (
              expired ? (
                <p className="rounded-lg bg-surface-2 px-3 py-6 text-center text-[12.5px] text-ink-3">Higgsfield deleted these files after 7 days.</p>
              ) : (
                <div className={c.output!.urls!.length > 1 ? 'grid grid-cols-2 gap-2' : ''}>
                  {c.output!.urls!.map((u) => (
                    <div key={u} className="group relative">
                      {c.kind === 'video'
                        ? <video src={u} controls playsInline preload="metadata" className="w-full rounded-lg bg-black ring-1 ring-line" />
                        // eslint-disable-next-line @next/next/no-img-element
                        : <img src={u} alt={c.productTitle ?? 'Generated image'} loading="lazy" className="w-full rounded-lg object-cover ring-1 ring-line" />}
                      <a href={u} target="_blank" rel="noreferrer" download className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-surface/90 px-2 py-1 text-[12px] font-medium shadow-sm ring-1 ring-line hover:bg-surface">
                        <Download className="size-3" />Download
                      </a>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-2">
        <span className="flex-1 truncate text-[12px] text-ink-3">
          {when(c.createdAt)}
          {c.kind !== 'copy' && c.status === 'ready' && c.expiresAt && !expired && <> · download before {new Date(c.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</>}
        </span>
        {c.kind !== 'copy' && <CopyText text={c.brief} label="Copy prompt" />}
        {editable && <ActionButton action={deleteCreative.bind(null, id)} variant="ghost" confirm="Delete this from the gallery?">Delete</ActionButton>}
      </footer>
    </article>
  );
}
