/**
 * Pure parser for Zaptick's outbound webhook: { event, timestamp, data, wabaId, userId }.
 *
 * Shapes seen in Zaptick's dispatcher:
 *   message.sent|delivered|read|failed  data.message = { id: wamid, status, recipient, error: { code, message } }
 *   campaign.*                          data.campaign = { …same, campaignId }
 *   customer.message                    data.message = { whatsappMessageId, type, content, from, contact: { phone } }
 *   message.button_click                data.message = { whatsappMessageId, contact, interaction: { button: { text, payload } } }
 * Field names are read tolerantly; anything unrecognised is ignored.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (...vals: unknown[]): string | undefined => {
  for (const v of vals) if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return String(v).trim();
  return undefined;
};

export const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, replied: 4 };
const STATUS_EVENTS = new Set(['sent', 'delivered', 'read', 'failed']);
const REPLY_EVENTS = /(received|customer\.message|button|reply|response|inbox\.message)/i;

export interface ParsedWebhook {
  event: string;
  kind: 'status' | 'reply' | 'other';
  status?: 'sent' | 'delivered' | 'read' | 'failed';
  messageIds: string[];
  logId?: string;
  phone?: string;
  error?: string;
  payload?: string;
  text?: string;
  contextId?: string;
  at: Date;
}

/** Pure: pull what we need out of any Zaptick webhook body. */
export function parseZaptickWebhook(body: unknown): ParsedWebhook {
  const b = obj(body);
  const event = String(b.event ?? b.type ?? '').toLowerCase();
  const data = obj(b.data ?? b);
  const m = obj(data.message ?? data.campaign ?? data);
  const contact = obj(m.contact ?? data.contact);
  const interaction = obj(m.interaction ?? data.interaction);
  const button = obj(interaction.button ?? m.button ?? data.button);
  const interactive = obj(m.interactiveData ?? data.interactiveData ?? m.interactive);
  const reply = obj(interactive.button_reply ?? interactive.list_reply);
  const metadata = obj(m.metadata ?? data.metadata ?? b.metadata);
  const err = m.error ?? data.error;
  const errObj = obj(err);
  const context = obj(m.context ?? data.context);

  const suffix = event.split('.').pop() ?? '';
  const rawStatus = String(m.status ?? data.status ?? '').toLowerCase();
  const status = (STATUS_EVENTS.has(suffix) ? suffix : STATUS_EVENTS.has(rawStatus) ? rawStatus : undefined) as ParsedWebhook['status'];
  const payload = str(button.payload, reply.id, interactive.id, data.payload, m.payload, data.buttonPayload);
  const text = str(button.text, reply.title, interactive.title, data.text, m.text && typeof m.text === 'object' ? obj(m.text).body : m.text, m.content, m.body, data.content);
  const isReply = REPLY_EVENTS.test(event) || (!status && !!(payload || text));
  const ts = Number(b.timestamp);

  return {
    event,
    kind: isReply ? 'reply' : status ? 'status' : 'other',
    status: isReply ? undefined : status,
    messageIds: [...new Set([m.whatsappMessageId, m.id, m.messageId, data.messageId, data.whatsappMessageId, data.id].map((v) => str(v)).filter((v): v is string => !!v))],
    logId: str(metadata.logId),
    phone: str(m.from, contact.phone, data.from, data.phone, m.recipient, m.phone, m.to),
    error: str(errObj.message, typeof err === 'string' ? err : undefined, errObj.code),
    payload,
    text,
    contextId: str(context.id, m.contextId, data.contextId),
    at: Number.isFinite(ts) && ts > 0 ? new Date(ts < 1e12 ? ts * 1000 : ts) : new Date(),
  };
}

