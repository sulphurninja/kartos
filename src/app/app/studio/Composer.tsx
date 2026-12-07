'use client';

import { useState } from 'react';
import Link from 'next/link';
import * as G from '@/components/brand/glyphs';
import { ActionForm, Field, Input, Select, SubmitButton, Textarea } from '@/components/ui/forms';
import { cx } from '@/components/ui/kit';
import { ANGLES, CHANNELS, LANGS } from '@/lib/studio/prompt';
import { createCopy, createMedia } from './actions';

export interface ComposerProduct { id: string; title: string; image?: string; price: number }
export interface Prefill {
  mode?: 'copy' | 'image' | 'video';
  productId?: string;
  angle?: string;
  channel?: string;
  language?: string;
  competitorId?: string;
  competitorNote?: string;
  freeText?: string;
  source?: string;
  sourceLabel?: string;
}

const MODES = [
  { id: 'copy', label: 'Copy', icon: G.Text },
  { id: 'image', label: 'Image', icon: G.Image },
  { id: 'video', label: 'Video', icon: G.Video },
] as const;

const FORMAT_OPTIONS = [
  { value: 'square', label: 'Square 1:1 (feed)' },
  { value: 'portrait', label: 'Portrait 3:4 (feed)' },
  { value: 'story', label: 'Story / Reel 9:16' },
  { value: 'landscape', label: 'Landscape 16:9' },
];

export function Composer({ products, competitors, prefill, claudeReady, imageReady, videoReady, editable }: {
  products: ComposerProduct[];
  competitors: Array<{ id: string; name: string }>;
  prefill: Prefill;
  claudeReady: boolean;
  imageReady: boolean;
  videoReady: boolean;
  editable: boolean;
}) {
  const [mode, setMode] = useState<'copy' | 'image' | 'video'>(prefill.mode ?? 'copy');
  const [productId, setProductId] = useState(prefill.productId ?? (products.length && !prefill.freeText ? products[0]!.id : ''));
  const [competitorId, setCompetitorId] = useState(prefill.competitorId ?? '');
  const product = products.find((p) => p.id === productId);
  const ready = mode === 'copy' ? claudeReady : mode === 'image' ? imageReady : videoReady;

  const productField = (
    <Field label="Product" htmlFor="s-product" hint={products.length ? undefined : 'No products synced from Shopify yet. Describe it below instead.'}>
      <div className="flex items-center gap-2.5">
        {product?.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={product.image} alt="" className="size-9 shrink-0 rounded-md object-cover ring-1 ring-line" />
          : null}
        <Select
          id="s-product"
          name="productId"
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          options={[{ value: '', label: products.length ? 'None, describe it instead' : 'No products yet' }, ...products.map((p) => ({ value: p.id, label: p.title }))]}
        />
      </div>
    </Field>
  );
  const angleField = (
    <Field label="Angle" htmlFor="s-angle">
      <Select id="s-angle" name="angle" defaultValue={prefill.angle ?? 'benefit'} options={ANGLES.map((a) => ({ value: a.id, label: `${a.label} · ${a.hint}` }))} />
    </Field>
  );

  return (
    <div className="overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line">
      <div className="flex items-center gap-1 border-b border-line px-3 pt-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={cx('relative -mb-px flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-[13px] font-medium transition-colors', mode === m.id ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink')}
          >
            <m.icon className="size-3.5" />{m.label}
          </button>
        ))}
        {prefill.sourceLabel && <span className="ml-auto truncate pb-2 text-[12px] text-ink-3">{prefill.sourceLabel}</span>}
      </div>

      {!ready && (
        <div className="border-b border-line bg-warning-bg px-5 py-3 text-[13px] text-warning-text">
          {mode === 'copy'
            ? <>Copy needs AI. <Link href="/app/integrations" className="font-semibold underline">Connect AI in Integrations</Link>, or ask your admin to add a platform key.</>
            : mode === 'image'
              ? <>Image generation needs the platform OpenAI key. Ask your admin to add it.</>
              : <>Videos are made with Higgsfield. <Link href="/app/integrations" className="font-semibold underline">Add your Higgsfield API key</Link> to turn this on.</>}
        </div>
      )}

      {mode === 'copy' ? (
        <ActionForm key="copy" action={createCopy} className="grid gap-4 p-5 md:grid-cols-2">
          <input type="hidden" name="source" value={prefill.source ?? ''} />
          {productField}
          {angleField}
          <Field label={productId ? 'Anything to add (optional)' : 'What should we write about?'} htmlFor="s-free" className="md:col-span-2" hint="Facts only: offers, codes, ingredients, reviews you can back up. The AI won’t invent them.">
            <Textarea id="s-free" name="freeText" rows={2} defaultValue={prefill.freeText ?? ''} placeholder={productId ? 'e.g. Free shipping above ₹499 this week; 4.6★ from 2,100 reviews' : 'e.g. Handmade soy candles, ₹699, 40-hour burn, gift-ready box'} />
          </Field>
          <Field label="Channel" htmlFor="s-channel">
            <Select id="s-channel" name="channel" defaultValue={prefill.channel ?? 'meta_ad'} options={CHANNELS.map((c) => ({ value: c.id, label: `${c.label} · ${c.hint}` }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Language" htmlFor="s-lang">
              <Select id="s-lang" name="language" defaultValue={prefill.language ?? 'en'} options={LANGS.map((l) => ({ value: l.id, label: l.label }))} />
            </Field>
            <Field label="Variants" htmlFor="s-count">
              <Select id="s-count" name="count" defaultValue="4" options={['3', '4', '5']} />
            </Field>
          </div>
          <Field label="Festival or occasion (optional)" htmlFor="s-occ" hint="Used with the festival angle">
            <Input id="s-occ" name="occasion" placeholder="Diwali, Raksha Bandhan, wedding season…" />
          </Field>
          <Field label="Competitor angle (optional)" htmlFor="s-comp" hint={competitors.length ? 'Adds their prices and sales as context. Never named in the copy.' : 'Track competitors to use this.'}>
            <Select id="s-comp" name="competitorId" value={competitorId} onChange={(e) => setCompetitorId(e.target.value)} disabled={!competitors.length} options={[{ value: '', label: 'None' }, ...competitors.map((c) => ({ value: c.id, label: c.name }))]} />
          </Field>
          {(competitorId || prefill.competitorNote) && (
            <Field label="What they did" htmlFor="s-cnote" className="md:col-span-2">
              <Textarea id="s-cnote" name="competitorNote" rows={2} defaultValue={prefill.competitorNote ?? ''} placeholder="e.g. They cut their serum to ₹499 this week" />
            </Field>
          )}
          <div className="flex items-center gap-3 md:col-span-2">
            <SubmitButton disabled={!ready || !editable}>Write variants</SubmitButton>
            <span className="text-[12px] text-ink-3">{editable ? 'Takes 10–20 seconds. Saved to the gallery below.' : 'Viewers can’t generate.'}</span>
          </div>
        </ActionForm>
      ) : (
        <ActionForm key={mode} action={createMedia} className="grid gap-4 p-5 md:grid-cols-2">
          <input type="hidden" name="kind" value={mode} />
          <input type="hidden" name="source" value={prefill.source ?? ''} />
          {productField}
          {angleField}
          <Field label="Format" htmlFor="s-format">
            <Select id="s-format" name="format" defaultValue={mode === 'video' ? 'story' : 'square'} options={FORMAT_OPTIONS} />
          </Field>
          {mode === 'image' ? (
            <Field label="Images" htmlFor="s-batch" hint="4 uses four times the credits">
              <Select id="s-batch" name="batch" defaultValue="1" options={[{ value: '1', label: '1 image' }, { value: '4', label: '4 images' }]} />
            </Field>
          ) : (
            <Field label="Length" htmlFor="s-dur">
              <Select id="s-dur" name="duration" defaultValue="5" options={[{ value: '5', label: '5 seconds' }, { value: '8', label: '8 seconds' }, { value: '10', label: '10 seconds' }]} />
            </Field>
          )}
          <Field label="Scene and direction" htmlFor="s-dir" className="md:col-span-2" hint={product?.image ? 'The product photo is sent as the reference.' : mode === 'video' ? 'Video needs a reference photo: pick a product with an image or paste an image URL.' : undefined}>
            <Textarea id="s-dir" name="direction" rows={2} placeholder="e.g. On a marble bathroom shelf in warm morning light, a hand reaching for it" />
          </Field>
          {!product?.image && (
            <Field label="Reference image URL (optional)" htmlFor="s-ref" className="md:col-span-2">
              <Input id="s-ref" name="referenceUrl" type="url" placeholder="https://cdn.shopify.com/…" />
            </Field>
          )}
          <div className="flex items-center gap-3 md:col-span-2">
            <SubmitButton disabled={!ready || !editable}>{mode === 'image' ? 'Generate image' : 'Generate video'}</SubmitButton>
            <span className="text-[12px] text-ink-3">{mode === 'image' ? 'Made with OpenAI’s image model. Results appear in the gallery.' : 'Runs on your Higgsfield credits. Results appear in the gallery.'}</span>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
