import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Product from '@/models/Product';
import { adminGraphQL } from '@/lib/shopify/admin';
import { numericId, parseTags } from '@/lib/commerce/normalize';

type Rest = Record<string, any>;
const num = (v: unknown) => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : undefined; };
const strip = (html?: string) => html?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);

/** products/create and products/update webhook payload -> Product row. */
export async function upsertProductFromWebhook(workspaceId: string, shop: string, p: Rest) {
  await dbConnect();
  const variants: Rest[] = Array.isArray(p.variants) ? p.variants : [];
  const prices = variants.map((v) => num(v.price)).filter((x): x is number => x != null);
  const compare = variants.map((v) => num(v.compare_at_price)).filter((x): x is number => x != null && x > 0);
  await Product.updateOne(
    { workspaceId: new mongoose.Types.ObjectId(workspaceId), shop, productId: numericId(p.admin_graphql_api_id ?? p.id) },
    {
      $set: {
        title: p.title ?? 'Untitled', handle: p.handle, status: p.status, vendor: p.vendor, productType: p.product_type,
        description: strip(p.body_html),
        image: p.image?.src ?? p.images?.[0]?.src,
        images: (Array.isArray(p.images) ? p.images : []).map((i: Rest) => i.src).filter(Boolean).slice(0, 8),
        price: prices.length ? Math.min(...prices) : 0,
        compareAtPrice: compare.length ? Math.max(...compare) : undefined,
        inventory: variants.reduce((s, v) => s + (Number(v.inventory_quantity) || 0), 0),
        tags: parseTags(p.tags),
        updatedAtShopify: p.updated_at ? new Date(p.updated_at) : new Date(),
      },
    },
    { upsert: true },
  );
}

export async function deleteProduct(workspaceId: string, shop: string, id: unknown) {
  await dbConnect();
  await Product.deleteOne({ workspaceId: new mongoose.Types.ObjectId(workspaceId), shop, productId: numericId(id) });
}

interface GqlProduct {
  id: string; title: string; handle: string; status: string; vendor: string; productType: string; description: string; tags: string[]; updatedAt: string;
  totalInventory: number | null;
  featuredImage: { url: string } | null;
  images: { nodes: Array<{ url: string }> };
  priceRangeV2: { minVariantPrice: { amount: string } };
  compareAtPriceRange: { maxVariantCompareAtPrice: { amount: string } } | null;
}

/** Pull the whole catalogue (paged, 100 at a time). Fine up to a few thousand products. */
export async function syncProducts(workspaceId: string, shop: string): Promise<number> {
  await dbConnect();
  let after: string | null = null;
  let count = 0;
  for (let page = 0; page < 100; page++) {
    const data: { products: { nodes: GqlProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await adminGraphQL(
      shop,
      `query P($after: String) { products(first: 100, after: $after) {
        nodes { id title handle status vendor productType description tags updatedAt totalInventory
          featuredImage { url } images(first: 6) { nodes { url } }
          priceRangeV2 { minVariantPrice { amount } }
          compareAtPriceRange { maxVariantCompareAtPrice { amount } } }
        pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    const ws = new mongoose.Types.ObjectId(workspaceId);
    if (data.products.nodes.length) {
      await Product.bulkWrite(data.products.nodes.map((p) => ({
        updateOne: {
          filter: { workspaceId: ws, shop, productId: numericId(p.id) },
          update: {
            $set: {
              title: p.title, handle: p.handle, status: p.status?.toLowerCase(), vendor: p.vendor, productType: p.productType,
              description: p.description?.slice(0, 2000), tags: p.tags ?? [],
              image: p.featuredImage?.url, images: p.images.nodes.map((i) => i.url),
              price: num(p.priceRangeV2.minVariantPrice.amount) ?? 0,
              compareAtPrice: num(p.compareAtPriceRange?.maxVariantCompareAtPrice.amount) || undefined,
              inventory: p.totalInventory ?? undefined,
              updatedAtShopify: new Date(p.updatedAt),
            },
          },
          upsert: true,
        },
      })), { ordered: false });
    }
    count += data.products.nodes.length;
    if (!data.products.pageInfo.hasNextPage) break;
    after = data.products.pageInfo.endCursor;
  }
  return count;
}
