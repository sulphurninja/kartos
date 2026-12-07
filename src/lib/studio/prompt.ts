/**
 * Pure prompt building and prefill parsing for Studio. No I/O.
 */

export const ANGLES = [
  { id: 'benefit', label: 'Benefit', hint: 'What it does for the customer, concretely' },
  { id: 'social_proof', label: 'Social proof', hint: 'Reviews, customers, ratings, word of mouth' },
  { id: 'offer', label: 'Offer', hint: 'Price, bundle, free shipping, limited time' },
  { id: 'problem_solution', label: 'Problem → solution', hint: 'Name the pain, then the fix' },
  { id: 'occasion', label: 'Festival or occasion', hint: 'Diwali, Raksha Bandhan, wedding season, monsoon, Holi…' },
] as const;
export type Angle = (typeof ANGLES)[number]['id'];

export const CHANNELS = [
  { id: 'meta_ad', label: 'Meta ad', hint: 'Primary text, headline, description' },
  { id: 'whatsapp', label: 'WhatsApp message', hint: 'A short broadcast or journey message' },
  { id: 'pdp_bullets', label: 'Product page bullets', hint: '4–6 scannable bullets' },
] as const;
export type Channel = (typeof CHANNELS)[number]['id'];

export const LANGS = [
  { id: 'en', label: 'English' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'hi', label: 'Hindi' },
] as const;
export type Lang = (typeof LANGS)[number]['id'];

const has = <T extends string>(list: ReadonlyArray<{ id: T }>, v: unknown): v is T => typeof v === 'string' && list.some((x) => x.id === v);
export const asAngle = (v: unknown): Angle | undefined => (has(ANGLES, v) ? v : undefined);
export const asChannel = (v: unknown): Channel | undefined => (has(CHANNELS, v) ? v : undefined);
export const asLang = (v: unknown): Lang | undefined => (has(LANGS, v) ? v : undefined);

/** `from=ad:123` / `from=event:abc` → typed source. */
/** ad: our own fatigued ad · event: a competitor catalogue change · cad: a competitor's Meta ad. */
export function parseSource(v: unknown): { type: 'ad' | 'event' | 'cad'; id: string } | undefined {
  if (typeof v !== 'string') return undefined;
  const m = /^(ad|event|cad):([A-Za-z0-9_-]{1,64})$/.exec(v.trim());
  return m ? { type: m[1] as 'ad' | 'event' | 'cad', id: m[2]! } : undefined;
}

export interface CopyBrief {
  product?: { title: string; description?: string; price?: number; compareAtPrice?: number; productType?: string; tags?: string[] };
  freeText?: string;
  angle: Angle;
  channel: Channel;
  language: Lang;
  count: number;
  brand: { name?: string; voice?: string; audience?: string; usp?: string };
  competitorNote?: string;
  /** Context from a fatigued ad we are replacing. */
  replacing?: { name: string; headline?: string; body?: string };
  occasion?: string;
}

const LANG_RULES: Record<Lang, string> = {
  en: 'Write in clear Indian English. Use ₹ for prices with Indian digit grouping (₹1,299).',
  hinglish: 'Write in natural Hinglish: Hindi words in Roman script mixed with English the way urban Indians text (e.g. "Skin ko de glow, bina jhanjhat"). No Devanagari.',
  hi: 'Write in simple, conversational Hindi in Devanagari script. Keep brand and product names in their original spelling. Use ₹ for prices.',
};

const CHANNEL_RULES: Record<Channel, string> = {
  meta_ad: 'For each variant give: primaryText (the post text above the creative, 125 characters or fewer is ideal, at most 3 short lines, may use 1–2 emoji), headline (27 characters or fewer, shown under the image), description (27 characters or fewer) and cta (one of: Shop Now, Order Now, Learn More, Get Offer, Buy Now).',
  whatsapp: 'For each variant give: message (a WhatsApp marketing message, 2–5 short lines, under 550 characters, friendly and personal, may use *bold* WhatsApp formatting and 1–3 emoji, can include the placeholder {{name}} for the first name) and cta (a 1–3 word quick-reply button label, 20 characters or fewer).',
  pdp_bullets: 'For each variant give: bullets (4 to 6 product page bullets, each under 90 characters, leading with the benefit, concrete, no fluff) and headline (a one-line product tagline, under 60 characters).',
};

const ANGLE_RULES: Record<Angle, string> = {
  benefit: 'Lead with one concrete, specific benefit the customer feels. Avoid vague superlatives.',
  social_proof: 'Lean on social proof, but never invent numbers, ratings, reviews, awards or customer names. Use only what the brief states; otherwise speak generally ("loved by customers across India").',
  offer: 'Lead with the offer and the price. Only mention discounts, codes or deadlines that the brief states; never invent them.',
  problem_solution: 'Open with a relatable problem Indian customers have, then present the product as the fix.',
  occasion: 'Tie the product to a relevant Indian festival or occasion (the one named in the brief, or the next big one in season). Be culturally accurate and respectful.',
};

export function copySystemPrompt(): string {
  return [
    'You are a senior performance copywriter for Indian direct-to-consumer brands selling on Shopify.',
    'You write copy that sells to Indian shoppers on Meta, WhatsApp and product pages: specific, warm, honest, and compliant with Meta and WhatsApp commerce policies.',
    'Hard rules: never invent facts, claims, certifications, prices, discounts, review counts or testimonials that are not in the brief. No medical or guaranteed-result claims. No ALL CAPS shouting. No hashtags.',
    'Each variant must take a clearly different hook so the merchant can A/B test them. Give each a short label naming its hook.',
  ].join('\n');
}

export function buildCopyPrompt(b: CopyBrief): string {
  const lines: string[] = [];
  if (b.brand.name) lines.push(`Brand: ${b.brand.name}`);
  if (b.brand.voice) lines.push(`Brand voice: ${b.brand.voice}`);
  if (b.brand.audience) lines.push(`Audience: ${b.brand.audience}`);
  if (b.brand.usp) lines.push(`What makes the brand different: ${b.brand.usp}`);
  if (b.product) {
    const p = b.product;
    lines.push('', `Product: ${p.title}`);
    if (p.productType) lines.push(`Type: ${p.productType}`);
    if (p.price) lines.push(`Price: ₹${p.price.toLocaleString('en-IN')}${p.compareAtPrice && p.compareAtPrice > p.price ? ` (MRP ₹${p.compareAtPrice.toLocaleString('en-IN')})` : ''}`);
    if (p.description) lines.push(`Description: ${p.description.slice(0, 1200)}`);
    if (p.tags?.length) lines.push(`Tags: ${p.tags.slice(0, 15).join(', ')}`);
  }
  if (b.freeText) lines.push('', `Brief from the merchant: ${b.freeText.slice(0, 1500)}`);
  if (b.replacing) {
    lines.push('', `This replaces a fatigued Meta ad "${b.replacing.name}" whose audience has seen it too often. Keep the product, change the hook and wording substantially.`);
    if (b.replacing.headline) lines.push(`Old headline: ${b.replacing.headline}`);
    if (b.replacing.body) lines.push(`Old primary text: ${b.replacing.body.slice(0, 600)}`);
  }
  if (b.competitorNote) lines.push('', `Competitor context (use it to position us; never name or disparage the competitor): ${b.competitorNote.slice(0, 800)}`);
  if (b.occasion) lines.push('', `Occasion: ${b.occasion}`);
  lines.push(
    '',
    `Angle: ${ANGLE_RULES[b.angle]}`,
    `Channel: ${CHANNEL_RULES[b.channel]}`,
    `Language: ${LANG_RULES[b.language]}`,
    '',
    `Write exactly ${b.count} variants.`,
  );
  return lines.join('\n');
}

const FORMAT_WORDS: Record<string, string> = {
  square: 'square 1:1 feed ad',
  portrait: 'vertical 3:4 feed ad',
  story: 'full-screen 9:16 story/reel ad',
  landscape: 'wide 16:9 ad',
};

/** Image / video prompt for Higgsfield from a product and the merchant's direction. */
export function buildMediaPrompt(input: { kind: 'image' | 'video'; productTitle?: string; productType?: string; direction?: string; angle?: Angle; format: string; brandVoice?: string }): string {
  const parts: string[] = [];
  const subject = input.productTitle ? `${input.productTitle}${input.productType ? ` (${input.productType})` : ''}` : 'the product';
  if (input.kind === 'image') {
    parts.push(`Professional product advertising photo of ${subject}, for a ${FORMAT_WORDS[input.format] ?? 'social ad'} targeting Indian shoppers.`);
    parts.push('The product is the clear hero, sharp and true to its real packaging, colours and label. Clean composition with space for a headline. No text, no logos added, no watermarks.');
  } else {
    parts.push(`Short ${FORMAT_WORDS[input.format] ?? 'social'} video ad featuring ${subject}, shot like premium UGC for Indian shoppers.`);
    parts.push('Keep the product exactly as in the reference image: same packaging, colours and label. Smooth, natural camera movement; the product stays in frame and in focus.');
  }
  const angleScene: Partial<Record<Angle, string>> = {
    benefit: 'Show the product in use, the result it delivers visible and believable.',
    social_proof: 'Lifestyle scene with a relatable Indian customer enjoying the product.',
    offer: 'Bright, energetic, gift-like presentation that feels like a deal.',
    problem_solution: 'Before-and-after mood: a relatable everyday problem, resolved by the product.',
    occasion: 'Festive Indian setting appropriate to the season (diyas, marigolds, rangoli, or wedding décor as fitting), tasteful and warm.',
  };
  if (input.angle && angleScene[input.angle]) parts.push(angleScene[input.angle]!);
  if (input.brandVoice) parts.push(`Mood should match this brand voice: ${input.brandVoice.slice(0, 200)}.`);
  if (input.direction) parts.push(input.direction.slice(0, 800));
  return parts.join(' ');
}
