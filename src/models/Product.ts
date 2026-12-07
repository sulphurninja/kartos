import mongoose, { Document, Schema } from 'mongoose';

/** Catalogue mirror from Shopify: what Studio makes ads for and Offers discount. */
export interface IProduct extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  productId: string;
  title: string;
  handle?: string;
  status?: string;
  vendor?: string;
  productType?: string;
  description?: string;
  image?: string;
  images: string[];
  price: number;
  compareAtPrice?: number;
  inventory?: number;
  tags: string[];
  updatedAtShopify?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ProductSchema = new Schema<IProduct>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true, lowercase: true, trim: true },
    productId: { type: String, required: true },
    title: { type: String, required: true },
    handle: String,
    status: String,
    vendor: String,
    productType: String,
    description: String,
    image: String,
    images: { type: [String], default: [] },
    price: { type: Number, default: 0 },
    compareAtPrice: Number,
    inventory: Number,
    tags: { type: [String], default: [] },
    updatedAtShopify: Date,
  },
  { timestamps: true },
);

ProductSchema.index({ workspaceId: 1, shop: 1, productId: 1 }, { unique: true });
ProductSchema.index({ workspaceId: 1, title: 'text' });

export default (mongoose.models.Product as mongoose.Model<IProduct>) ||
  mongoose.model<IProduct>('Product', ProductSchema);
