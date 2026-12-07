import { describe, it, expect } from 'vitest';
import { parseZaptickWebhook } from './webhook';

describe('parseZaptickWebhook', () => {
  it('reads a delivery status', () => {
    const p = parseZaptickWebhook({ event: 'message.delivered', timestamp: 1767000000000, data: { message: { id: 'wamid.1', status: 'delivered', recipient: '919876543210' } } });
    expect(p).toMatchObject({ kind: 'status', status: 'delivered', messageIds: ['wamid.1'], phone: '919876543210' });
    expect(p.at.getTime()).toBe(1767000000000);
  });

  it('reads a failure with its reason', () => {
    const p = parseZaptickWebhook({ event: 'message.failed', data: { message: { id: 'wamid.2', error: { code: '131026', message: 'Message undeliverable' } } } });
    expect(p).toMatchObject({ kind: 'status', status: 'failed', error: 'Message undeliverable' });
  });

  it('reads campaign statuses and echoed metadata', () => {
    const p = parseZaptickWebhook({ event: 'campaign.read', data: { campaign: { id: 'wamid.3', status: 'read', metadata: { logId: 'abc' } } } });
    expect(p).toMatchObject({ kind: 'status', status: 'read', logId: 'abc' });
  });

  it('reads a button click with payload', () => {
    const p = parseZaptickWebhook({
      event: 'message.button_click',
      data: { message: { whatsappMessageId: 'wamid.4', contact: { phone: '919999999999' }, interaction: { type: 'button_reply', button: { text: 'Confirm order', payload: 'cod_confirm' } } } },
    });
    expect(p).toMatchObject({ kind: 'reply', payload: 'cod_confirm', text: 'Confirm order', phone: '919999999999' });
  });

  it('reads an inbound text message', () => {
    const p = parseZaptickWebhook({ event: 'customer.message', data: { message: { whatsappMessageId: 'wamid.5', type: 'button', content: 'Cancel order', from: '919888888888' } } });
    expect(p).toMatchObject({ kind: 'reply', text: 'Cancel order', phone: '919888888888' });
    expect(p.status).toBeUndefined();
  });

  it('tolerates flat bodies and junk', () => {
    expect(parseZaptickWebhook({ event: 'button_click', data: { phone: '91777', payload: 'cod_cancel:55' } })).toMatchObject({ kind: 'reply', payload: 'cod_cancel:55' });
    expect(parseZaptickWebhook(null).kind).toBe('other');
    expect(parseZaptickWebhook({ event: 'template.status_update', data: { template: {} } }).kind).toBe('other');
  });
});
