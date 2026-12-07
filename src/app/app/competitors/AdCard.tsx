'use client';

/* eslint-disable @next/next/no-img-element */
import { useState } from 'react';
import Link from 'next/link';
import { ExternalLink, ImageOff, Layers, Play, Wand2 } from 'lucide-react';
import { Badge, cx } from '@/components/ui/kit';
import { btnClass } from '@/components/ui/forms';

export interface AdView {
  id: string;
  competitorId: string;
  competitorName?: string;
  adArchiveId: string;
  active: boolean;
  days: number;
  winner: boolean;
  startedAt?: string;
  endedAt?: string;
  format: string;
  variants: number;
  platforms: string[];
  media?: string;
  isVideo: boolean;
  body?: string;
  title?: string;
  cta?: string;
  analysis?: { hook: string; angle: string; offer: { kind: string; text: string | null }; whyItWorks: string; counterIdea: string; product: string | null; language: string };
  analysisState: 'done' | 'pending' | 'no_ai' | 'error';
}

export const ANGLE_LABEL: Record<string, string> = {
  offer: 'Offer-led', problem_solution: 'Problem → solution', social_proof: 'Social proof', ugc_testimonial: 'UGC testimonial',
  founder_story: 'Founder story', ingredient_science: 'Ingredients & science', before_after: 'Before / after', comparison: 'Comparison',
  lifestyle: 'Lifestyle', product_demo: 'Product demo', festive_seasonal: 'Festive / seasonal', launch: 'Launch', other: 'Other',
};

const PLATFORM: Record<string, string> = { FACEBOOK: 'FB', INSTAGRAM: 'IG', MESSENGER: 'Msg', AUDIENCE_NETWORK: 'AN', WHATSAPP: 'WA', THREADS: 'Th' };

function Media({ src, isVideo, archiveId }: { src?: string; isVideo: boolean; archiveId: string }) {
  const [broken, setBroken] = useState(!src);
  return (
    <div className="relative aspect-square overflow-hidden rounded-t-xl bg-surface-2">
      {!broken && src ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
      ) : (
        <a href={`https://www.facebook.com/ads/library/?id=${archiveId}`} target="_blank" rel="noreferrer" className="grid size-full place-items-center text-center text-[12px] text-ink-3 hover:text-ink">
          <span className="flex flex-col items-center gap-1.5"><ImageOff className="size-5" />Creative link expired.<br />Open it in the Ad Library</span>
        </a>
      )}
      {isVideo && !broken && (
        <span className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="grid size-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm"><Play className="ml-0.5 size-5 fill-current" /></span>
        </span>
      )}
    </div>
  );
}

export function AdCard({ ad, canAct }: { ad: AdView; canAct: boolean }) {
  const [more, setMore] = useState(false);
  const a = ad.analysis;
  const copy = ad.body ?? ad.title;
  return (
    <article className="flex flex-col rounded-xl bg-surface shadow-card ring-1 ring-line">
      <div className="relative">
        <Media src={ad.media} isVideo={ad.isVideo} archiveId={ad.adArchiveId} />
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
          {ad.winner && <span className="rounded-md bg-[var(--lime)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--midnight)] shadow-sm">Winner</span>}
          {!ad.active && <span className="rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">Stopped</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-3">
          {ad.competitorName && <span className="font-semibold text-ink">{ad.competitorName}</span>}
          <span className="num font-medium text-ink-2">{ad.days} day{ad.days === 1 ? '' : 's'}{ad.active ? ' live' : ''}</span>
          {ad.variants > 1 && <span className="inline-flex items-center gap-1"><Layers className="size-3" />{ad.variants} variants</span>}
          <span>{ad.platforms.map((p) => PLATFORM[p] ?? p).join(' · ')}</span>
        </div>

        {a ? (
          <>
            <p className="text-[13.5px] font-semibold leading-snug">“{a.hook}”</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge>{ANGLE_LABEL[a.angle] ?? a.angle}</Badge>
              {a.offer.kind !== 'none' && a.offer.text && <Badge tone="warning">{a.offer.text}</Badge>}
              {a.language && a.language !== 'English' && <Badge tone="info">{a.language}</Badge>}
            </div>
            <p className="text-[12.5px] leading-relaxed text-ink-2">{a.whyItWorks}</p>
            {more && (
              <div className="flex flex-col gap-2 border-t border-line pt-2.5 text-[12.5px] leading-relaxed">
                <p><span className="font-medium text-ink">How to answer it: </span><span className="text-ink-2">{a.counterIdea}</span></p>
                {copy && <p className="whitespace-pre-line text-ink-3">{copy.slice(0, 600)}</p>}
              </div>
            )}
          </>
        ) : (
          <>
            {copy ? <p className="line-clamp-4 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-2">{copy}</p> : <p className="text-[12.5px] text-ink-3">No copy on this ad.</p>}
            <p className="text-[11.5px] text-ink-3">
              {ad.analysisState === 'pending' ? 'Waiting for AI analysis.' : ad.analysisState === 'no_ai' ? 'Connect AI in Integrations to analyse ads.' : 'Analysis failed for this ad.'}
            </p>
          </>
        )}

        <div className="mt-auto flex items-center gap-1.5 pt-1">
          {canAct && <Link href={`/app/remix?ad=${ad.id}`} className={btnClass('primary', 'sm')}><Wand2 className="size-3.5" />Remix</Link>}
          {canAct && <a href={`/app/studio?from=cad:${ad.id}&competitor=${ad.competitorId}`} className={btnClass('ghost', 'sm')}>Write copy</a>}
          {a && <button type="button" onClick={() => setMore((m) => !m)} className={btnClass('ghost', 'sm')}>{more ? 'Less' : 'More'}</button>}
          <a href={`https://www.facebook.com/ads/library/?id=${ad.adArchiveId}`} target="_blank" rel="noreferrer" title="Open in the Ad Library" className={cx(btnClass('ghost', 'sm'), 'ml-auto px-2')}>
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}
