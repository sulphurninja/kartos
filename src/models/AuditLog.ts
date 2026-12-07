import mongoose, { Document, Schema } from 'mongoose';

/** Who did what, for the workspace activity log. Never stores secrets. */
export interface IAuditLog extends Document {
  workspaceId: mongoose.Types.ObjectId;
  actor: { kind: 'user' | 'agent' | 'system'; userId?: mongoose.Types.ObjectId; label?: string };
  action: string;
  target?: string;
  detail?: string;
  at: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    actor: { kind: { type: String, enum: ['user', 'agent', 'system'] }, userId: Schema.Types.ObjectId, label: String },
    action: { type: String, required: true },
    target: String,
    detail: String,
    at: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

AuditLogSchema.index({ workspaceId: 1, at: -1 });
AuditLogSchema.index({ workspaceId: 1, action: 1, at: -1 });
AuditLogSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 400 });

export default (mongoose.models.AuditLog as mongoose.Model<IAuditLog>) ||
  mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
