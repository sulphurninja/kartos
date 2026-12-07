import mongoose, { Document, Schema } from 'mongoose';

/** What a person decided about an agent move. Keyed by the move's stable id. */
export interface IMoveDecision extends Document {
  workspaceId: mongoose.Types.ObjectId;
  moveId: string;
  decision: 'approved' | 'dismissed';
  /** What approving actually created (an automation, campaign, offer...). */
  result?: { kind: string; id?: string; href?: string };
  decidedBy?: mongoose.Types.ObjectId;
  decidedAt: Date;
  /** Dismissed moves come back after this date if still relevant. */
  snoozeUntil?: Date;
}

const MoveDecisionSchema = new Schema<IMoveDecision>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    moveId: { type: String, required: true },
    decision: { type: String, enum: ['approved', 'dismissed'], required: true },
    result: { kind: String, id: String, href: String },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date, default: Date.now },
    snoozeUntil: Date,
  },
  { versionKey: false },
);

MoveDecisionSchema.index({ workspaceId: 1, moveId: 1 }, { unique: true });

export default (mongoose.models.MoveDecision as mongoose.Model<IMoveDecision>) ||
  mongoose.model<IMoveDecision>('MoveDecision', MoveDecisionSchema);
