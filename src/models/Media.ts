import mongoose, { Document, Schema } from 'mongoose';

/**
 * Files Kartos generates itself (e.g. OpenAI images), stored in MongoDB and
 * served from /api/media/<key>. `key` is a random 32-byte token, so the URL
 * can be handed to ad platforms without exposing anything guessable.
 */
export interface IMedia extends Document {
  workspaceId: mongoose.Types.ObjectId;
  key: string;
  contentType: string;
  bytes: number;
  data: Buffer;
  createdAt: Date;
}

const MediaSchema = new Schema<IMedia>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    key: { type: String, required: true, unique: true },
    contentType: { type: String, required: true },
    bytes: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default (mongoose.models.Media as mongoose.Model<IMedia>) || mongoose.model<IMedia>('Media', MediaSchema);
