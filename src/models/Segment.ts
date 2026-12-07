import mongoose, { Document, Schema } from 'mongoose';

/**
 * A saved audience: rules over the customer graph, compiled to a Mongo
 * filter by lib/segments. Counts are cached and refreshed on read.
 */
export interface SegmentRule { field: string; op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'exists'; value?: unknown }

export interface ISegment extends Document {
  workspaceId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  match: 'all' | 'any';
  rules: SegmentRule[];
  cachedCount?: number;
  cachedAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SegmentSchema = new Schema<ISegment>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: String,
    match: { type: String, enum: ['all', 'any'], default: 'all' },
    rules: [{ field: String, op: String, value: Schema.Types.Mixed, _id: false }],
    cachedCount: Number,
    cachedAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export default (mongoose.models.Segment as mongoose.Model<ISegment>) ||
  mongoose.model<ISegment>('Segment', SegmentSchema);
