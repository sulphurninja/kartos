import { describe, it, expect } from 'vitest';
import { adLibraryUrl, catalogStats, diffSnapshots, normaliseDomain, parseProduct, parseProductsJson, type SnapshotProduct } from './diff';
import { overlap, positionCatalog } from './match';

const p = (id: string, over: Partial<SnapshotProduct> = {}): SnapshotProduct => ({
  id, title: `Product ${id}`, handle: `product-${id}`, minPrice: 500, maxPrice: 500, available: true, ...over,
});

describe('parseProduct', () => {
  it('reads Shopify products.json shape', () => {
    const r = parseProduct({
      id: 123, title: 'Vitamin C Serum', handle: 'vit-c', product_type: 'Serum', created_at: '2026-01-01T00:00:00+05:30',
      images: [{ src: 'https://cdn.shopify.com/a.jpg' }],
      variants: [
        { price: '599.00', compare_at_price: '799.00', available: false },
        { price: '999.00', compare_at_price: null, available: true },
      ],
    });
    expect(r).toEqual({
      id: '123', title: 'Vitamin C Serum', handle: 'vit-c', productType: 'Serum', minPrice: 599, maxPrice: 999,
      compareAt: 799, available: true, image: 'https://cdn.shopify.com/a.jpg', createdAt: '2026-01-01T00:00:00+05:30',
    });
  });
  it('ignores compare_at equal to or below price and drops junk', () => {
    expect(parseProduct({ id: 1, title: 'X', variants: [{ price: '500', compare_at_price: '500' }] })?.compareAt).toBeUndefined();
    expect(parseProduct({ id: 1, title: 'X', variants: [] })).toBeNull();
    expect(parseProduct({ title: 'X', variants: [{ price: '1' }] })).toBeNull();
    expect(parseProductsJson({ nope: true })).toEqual([]);
    expect(parseProductsJson({ products: [{ id: 1, title: 'A', variants: [{ price: '10' }] }, { junk: 1 }] })).toHaveLength(1);
  });
  it('treats all variants unavailable as out of stock', () => {
    expect(parseProduct({ id: 1, title: 'X', variants: [{ price: '1', available: false }, { price: '2', available: false }] })?.available).toBe(false);
  });
});

describe('diffSnapshots', () => {
  it('emits nothing on the first check', () => {
    expect(diffSnapshots(null, [p('1')])).toEqual([]);
  });
  it('detects new and removed products', () => {
    const ev = diffSnapshots([p('1'), p('2')], [p('2'), p('3', { minPrice: 799 })]);
    expect(ev.map((e) => [e.kind, e.productId])).toEqual([['new_product', '3'], ['removed', '1']]);
    expect(ev[0]!.after).toBe(799);
  });
  it('detects price drops and increases, ignoring sub-1% noise', () => {
    const ev = diffSnapshots([p('1'), p('2'), p('3')], [p('1', { minPrice: 400 }), p('2', { minPrice: 600 }), p('3', { minPrice: 502 })]);
    expect(ev.map((e) => e.kind)).toEqual(['price_drop', 'price_increase']);
    expect(ev[0]!.change).toBeCloseTo(-0.2);
    expect(ev[0]!.before).toBe(500);
    expect(ev[0]!.after).toBe(400);
  });
  it('emits sale_started (not also price_drop) when a compare-at appears', () => {
    const ev = diffSnapshots([p('1')], [p('1', { minPrice: 400, compareAt: 500 })]);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'sale_started', before: 500, after: 400 });
    expect(ev[0]!.change).toBeCloseTo(-0.2);
  });
  it('emits sale_ended when the compare-at goes away', () => {
    const ev = diffSnapshots([p('1', { minPrice: 400, compareAt: 500 })], [p('1', { minPrice: 500 })]);
    expect(ev.map((e) => e.kind)).toEqual(['sale_ended']);
  });
  it('emits a price move while a sale continues', () => {
    const ev = diffSnapshots([p('1', { minPrice: 400, compareAt: 500 })], [p('1', { minPrice: 350, compareAt: 500 })]);
    expect(ev.map((e) => e.kind)).toEqual(['price_drop']);
  });
  it('tracks stock changes alongside price changes', () => {
    const ev = diffSnapshots(
      [p('1'), p('2', { available: false })],
      [p('1', { available: false, minPrice: 450 }), p('2', { available: true })],
    );
    expect(ev.map((e) => [e.kind, e.productId])).toEqual([['price_drop', '1'], ['out_of_stock', '1'], ['back_in_stock', '2']]);
  });
});

describe('catalogStats', () => {
  it('computes count, average, median and shares', () => {
    const s = catalogStats([p('1', { minPrice: 100 }), p('2', { minPrice: 300, compareAt: 400, available: false }), p('3', { minPrice: 800 })]);
    expect(s.products).toBe(3);
    expect(s.avgPrice).toBe(400);
    expect(s.medianPrice).toBe(300);
    expect(s.onSaleShare).toBeCloseTo(1 / 3);
    expect(s.inStockShare).toBeCloseTo(2 / 3);
    expect(s.avgDiscount).toBeCloseTo(0.25);
  });
  it('is all zeros for an empty catalogue', () => {
    expect(catalogStats([]).products).toBe(0);
  });
});

describe('normaliseDomain', () => {
  it('accepts URLs and bare domains', () => {
    expect(normaliseDomain('https://www.Mamaearth.in/collections/all?x=1')).toBe('www.mamaearth.in');
    expect(normaliseDomain('brand.myshopify.com')).toBe('brand.myshopify.com');
  });
  it('rejects junk and private targets', () => {
    expect(() => normaliseDomain('')).toThrow();
    expect(() => normaliseDomain('localhost')).toThrow();
    expect(() => normaliseDomain('127.0.0.1')).toThrow();
    expect(() => normaliseDomain('not a url')).toThrow();
  });
});

describe('adLibraryUrl', () => {
  it('builds an India, active-ads keyword search', () => {
    expect(adLibraryUrl('The Derma Co')).toBe('https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IN&q=The%20Derma%20Co&search_type=keyword_unordered');
  });
});

describe('positionCatalog', () => {
  it('matches by product type first, then by title overlap', () => {
    const theirs = [
      { id: 'a', title: 'Niacinamide Face Serum 30ml', productType: 'Serum', minPrice: 600, available: true, handle: 'a' },
      { id: 'b', title: 'Vitamin C Face Serum', productType: 'Serum', minPrice: 800, available: true, handle: 'b' },
      { id: 'c', title: 'Sunscreen SPF 50 Gel', productType: 'Sunscreen', minPrice: 400, available: true, handle: 'c' },
    ];
    const [serum, sun, other] = positionCatalog([
      { id: '1', title: 'Vitamin C Serum', productType: 'serum', price: 770 },
      { id: '2', title: 'Matte Sunscreen SPF 50', price: 500 },
      { id: '3', title: 'Hair oil', price: 300 },
    ], theirs);
    expect(serum!.matches.map((m) => m.id)).toEqual(['b', 'a']);
    expect(serum!.theirMedian).toBe(700);
    expect(serum!.gap).toBeCloseTo(0.1);
    expect(sun!.matches.map((m) => [m.id, m.by])).toEqual([['c', 'title']]);
    expect(sun!.gap).toBeCloseTo(0.25);
    expect(other!.matches).toEqual([]);
    expect(other!.gap).toBeNull();
  });
  it('scores title overlap', () => {
    expect(overlap('Vitamin C Serum', 'vitamin c serum')).toBe(1);
    expect(overlap('Hair oil', 'Face wash')).toBe(0);
  });
});
