import mongoose, { Document, Schema } from 'mongoose';

/** Every message we asked a provider to send, with its outcome. */
export interface IMessageLog extends Document {
  workspaceId: mongoose.Types.ObjectId;
  channel: 'whatsapp' | 'email' | 'sms';
  to: string;
  template?: string;
  body?: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'replied' | 'skipped';
  provider: 'zaptick';
  providerMessageId?: string;
  error?: string;
  source: { kind: 'automation' | 'campaign' | 'manual' | 'test'; id?: mongoose.Types.ObjectId; runId?: mongoose.Types.ObjectId; stepId?: string };
  customerKey?: string;
  /** transactional (COD, order updates) or marketing (recovery, campaigns): decides quiet hours and caps. */
  kind?: 'transactional' | 'marketing';
  sentAt: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  repliedAt?: Date;
  clickedAt?: Date;
  /** The shopper's reply text or button, when they answered this message. */
  reply?: string;
  /** Set once an order is credited to this message (campaign attribution). */
  attributedOrderId?: string;
  attributedRevenue?: number;
  createdAt: Date;
  updatedAt: Date;
}

const MessageLogSchema = new Schema<IMessageLog>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    channel: { type: String, enum: ['whatsapp', 'email', 'sms'], required: true },
    to: { type: String, required: true },
    template: String,
    body: String,
    status: { type: String, enum: ['queued', 'sent', 'delivered', 'read', 'failed', 'replied', 'skipped'], default: 'queued' },
    provider: { type: String, default: 'zaptick' },
    providerMessageId: String,
    error: String,
    source: {
      kind: { type: String, enum: ['automation', 'campaign', 'manual', 'test'] },
      id: Schema.Types.ObjectId,
      runId: Schema.Types.ObjectId,
      stepId: String,
    },
    customerKey: String,
    kind: { type: String, enum: ['transactional', 'marketing'] },
    sentAt: { type: Date, default: Date.now },
    deliveredAt: Date,
    readAt: Date,
    failedAt: Date,
    repliedAt: Date,
    clickedAt: Date,
    reply: String,
    attributedOrderId: String,
    attributedRevenue: Number,
  },
  { timestamps: true },
);

MessageLogSchema.index({ workspaceId: 1, sentAt: -1 });
MessageLogSchema.index({ workspaceId: 1, 'source.kind': 1, 'source.id': 1 });
MessageLogSchema.index({ providerMessageId: 1 }, { sparse: true });
MessageLogSchema.index({ workspaceId: 1, to: 1, sentAt: -1 });
MessageLogSchema.index({ 'source.runId': 1, 'source.stepId': 1 }, { sparse: true });
MessageLogSchema.index({ workspaceId: 1, attributedOrderId: 1 }, { sparse: true });

export default (mongoose.models.MessageLog as mongoose.Model<IMessageLog>) ||
  mongoose.model<IMessageLog>('MessageLog', MessageLogSchema);
