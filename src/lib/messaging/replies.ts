/**
 * Map a WhatsApp reply (quick-reply button or typed text) to a COD answer.
 * Pure. Button payloads like `cod_confirm:<orderId>` win; otherwise short
 * replies in English or Hinglish/Hindi are matched word by word, so
 * "Haan, confirm" confirms and "nahi chahiye" cancels, while a long message
 * that merely contains "no" is ignored.
 */
export interface CodAnswer { answer: 'confirm' | 'cancel'; orderId?: string; fromPayload: boolean }

const CONFIRM = new Set(['confirm', 'confirmed', 'yes', 'y', 'haan', 'han', 'haa', 'ha', 'haanji', 'ji', 'ok', 'okay', 'sure', 'हाँ', 'हां', 'हा', 'confirm_order', 'yes_confirm']);
const CANCEL = new Set(['cancel', 'cancelled', 'canceled', 'no', 'n', 'nahi', 'nahin', 'nai', 'na', 'nope', 'नहीं', 'नही', 'cancel_order', 'dont', "don't"]);

const PAYLOAD_RE = /^cod[_\-:]?(confirm|yes|cancel|no)(?:[:_\-|](.+))?$/i;

export function mapCodReply(input: { payload?: string | null; text?: string | null }): CodAnswer | null {
  const payload = input.payload?.trim();
  if (payload) {
    const m = payload.match(PAYLOAD_RE);
    if (m) {
      const answer = m[1]!.toLowerCase() === 'confirm' || m[1]!.toLowerCase() === 'yes' ? 'confirm' : 'cancel';
      return { answer, orderId: m[2]?.trim() || undefined, fromPayload: true };
    }
  }
  // A payload that isn't ours is often the button text itself; try it as text too.
  for (const raw of [input.text, payload]) {
    const a = matchText(raw);
    if (a) return { answer: a, fromPayload: false };
  }
  return null;
}

function matchText(raw?: string | null): 'confirm' | 'cancel' | null {
  const text = raw?.trim().toLowerCase();
  if (!text || text.length > 40) return null;
  const words = text.replace(/[^\p{L}\p{M}\p{N}'_\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 5) return null;
  const yes = words.some((w) => CONFIRM.has(w));
  const no = words.some((w) => CANCEL.has(w));
  if (yes && !no) return 'confirm';
  if (no && !yes) return 'cancel';
  // "Cancel order" has no confirm word; "Yes cancel" is ambiguous → explicit cancel wins.
  if (yes && no && words.includes('cancel')) return 'cancel';
  return null;
}
