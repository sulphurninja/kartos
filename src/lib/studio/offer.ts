/** Strip coupon codes ("Use Code: OMG", "with code GLOW30") from a competitor's offer: the code is theirs, the mechanic is not. */
export function offerWithoutCode(text: string): string {
  return text
    .replace(/[.,|·-]?\s*(with\s+|using\s+)?(use\s+)?(the\s+)?(coupon\s+|promo\s+)?code\s*[:-]?\s*[A-Z0-9]{2,}\b\.?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
