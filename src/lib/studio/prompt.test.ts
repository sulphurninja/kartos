import { describe, it, expect } from 'vitest';
import { asAngle, asChannel, asLang, buildCopyPrompt, buildMediaPrompt, parseSource } from './prompt';

describe('prefill parsing', () => {
  it('accepts only known values', () => {
    expect(asAngle('offer')).toBe('offer');
    expect(asAngle('nope')).toBeUndefined();
    expect(asChannel('whatsapp')).toBe('whatsapp');
    expect(asLang('hinglish')).toBe('hinglish');
    expect(asLang(undefined)).toBeUndefined();
  });
  it('parses from= sources and rejects junk', () => {
    expect(parseSource('ad:120211234')).toEqual({ type: 'ad', id: '120211234' });
    expect(parseSource('event:66f0a1b2c3d4e5f6a7b8c9d0')).toEqual({ type: 'event', id: '66f0a1b2c3d4e5f6a7b8c9d0' });
    expect(parseSource('ad:../../x')).toBeUndefined();
    expect(parseSource('order:1')).toBeUndefined();
    expect(parseSource('cad:66f0a1b2c3d4e5f6a7b8c9d0')).toEqual({ type: 'cad', id: '66f0a1b2c3d4e5f6a7b8c9d0' });
    expect(parseSource(5)).toBeUndefined();
  });
});

describe('buildCopyPrompt', () => {
  it('includes brand, product, angle, channel, language and count', () => {
    const p = buildCopyPrompt({
      product: { title: 'Vitamin C Serum', price: 599, compareAtPrice: 799, productType: 'Serum' },
      angle: 'offer', channel: 'meta_ad', language: 'hinglish', count: 4,
      brand: { name: 'Glow Co', voice: 'Warm, witty', audience: 'Women 22–35 in metros' },
      competitorNote: 'Rival cut their serum to ₹499',
      replacing: { name: 'Serum static v3', headline: 'Glow up', body: 'Old text' },
    });
    expect(p).toContain('Brand: Glow Co');
    expect(p).toContain('Price: ₹599 (MRP ₹799)');
    expect(p).toContain('Hinglish');
    expect(p).toContain('primaryText');
    expect(p).toContain('Write exactly 4 variants.');
    expect(p).toContain('Rival cut their serum');
    expect(p).toContain('fatigued Meta ad "Serum static v3"');
  });
  it('works from free text alone', () => {
    const p = buildCopyPrompt({ freeText: 'Handmade soy candles', angle: 'occasion', channel: 'whatsapp', language: 'hi', count: 3, brand: {} });
    expect(p).toContain('Handmade soy candles');
    expect(p).toContain('Devanagari');
    expect(p).not.toContain('Product:');
  });
});

describe('buildMediaPrompt', () => {
  it('describes the product, format and angle', () => {
    const p = buildMediaPrompt({ kind: 'image', productTitle: 'Kartos Face Oil', format: 'story', angle: 'occasion', direction: 'Gold tones' });
    expect(p).toContain('Kartos Face Oil');
    expect(p).toContain('9:16');
    expect(p).toContain('Festive');
    expect(p).toContain('Gold tones');
  });
});
