import { describe, it, expect } from 'vitest';
import { mapCodReply } from './replies';

describe('mapCodReply', () => {
  it('prefers structured payloads with an order id', () => {
    expect(mapCodReply({ payload: 'cod_confirm:5512345', text: 'Yes' })).toEqual({ answer: 'confirm', orderId: '5512345', fromPayload: true });
    expect(mapCodReply({ payload: 'COD_CANCEL:77' })).toEqual({ answer: 'cancel', orderId: '77', fromPayload: true });
    expect(mapCodReply({ payload: 'cod_confirm' })).toEqual({ answer: 'confirm', orderId: undefined, fromPayload: true });
  });

  it('maps button and typed text in English and Hinglish', () => {
    for (const t of ['Confirm order', 'Yes', 'haan', 'Haan ji', 'हाँ', 'YES ✅', 'ok']) expect(mapCodReply({ text: t })?.answer).toBe('confirm');
    for (const t of ['Cancel order', 'No', 'nahi', 'Nahi chahiye', 'नहीं', 'Yes cancel']) expect(mapCodReply({ text: t })?.answer).toBe('cancel');
  });

  it('treats an unknown payload as button text', () => {
    expect(mapCodReply({ payload: 'Confirm Order' })?.answer).toBe('confirm');
  });

  it('ignores long or unrelated messages', () => {
    expect(mapCodReply({ text: 'When will my order arrive? I said no to the courier yesterday' })).toBeNull();
    expect(mapCodReply({ text: 'Where is my parcel' })).toBeNull();
    expect(mapCodReply({ text: '' })).toBeNull();
  });
});
