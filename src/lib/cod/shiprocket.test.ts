import { describe, it, expect } from 'vitest';
import { classifyStatus, orderRefsFrom, parseShiprocketEvent, parseShiprocketTime } from './shiprocket-parse';

describe('classifyStatus', () => {
  it('spots RTO in all its spellings', () => {
    for (const s of ['RTO INITIATED', 'RTO IN TRANSIT', 'rto_delivered', 'RTO-OFD', 'RTO', 'Returned to Origin']) expect(classifyStatus(s)).toBe('rto');
  });
  it('delivered only when exactly delivered', () => {
    expect(classifyStatus('DELIVERED')).toBe('delivered');
    expect(classifyStatus('Delivered')).toBe('delivered');
    expect(classifyStatus('OUT FOR DELIVERY')).toBe('other');
    expect(classifyStatus('UNDELIVERED')).toBe('other');
  });
  it('cancellations and everything else', () => {
    expect(classifyStatus('CANCELED')).toBe('cancelled');
    expect(classifyStatus('IN TRANSIT')).toBe('other');
    expect(classifyStatus('PORTRAIT')).toBe('other'); // contains "rt", not RTO
  });
});

describe('parseShiprocketTime', () => {
  it('reads Shiprocket DD MM YYYY HH:mm:ss as IST', () => {
    expect(parseShiprocketTime('23 05 2023 11:43:52')?.toISOString()).toBe('2023-05-23T06:13:52.000Z');
  });
  it('reads ISO and epoch, rejects junk', () => {
    expect(parseShiprocketTime('2023-05-23T06:13:52Z')?.toISOString()).toBe('2023-05-23T06:13:52.000Z');
    expect(parseShiprocketTime(1684822432)?.toISOString()).toBe('2023-05-23T06:13:52.000Z');
    expect(parseShiprocketTime('soon')).toBeUndefined();
    expect(parseShiprocketTime('')).toBeUndefined();
  });
});

describe('orderRefsFrom', () => {
  it('strips # and shipment suffixes', () => {
    expect(orderRefsFrom('#1042')).toEqual(['1042']);
    expect(orderRefsFrom('1042_98765', 5550001)).toEqual(['1042_98765', '1042', '5550001']);
    expect(orderRefsFrom(undefined, '')).toEqual([]);
  });
});

describe('parseShiprocketEvent', () => {
  it('parses an RTO scan', () => {
    const e = parseShiprocketEvent({
      awb: 59629792084, courier_name: 'Delhivery Surface', current_status: 'RTO IN TRANSIT', shipment_status: 'RTO IN TRANSIT',
      current_timestamp: '23 05 2023 11:43:52', order_id: '1373900_150876814', channel_order_id: '#1042', is_return: 0,
    });
    expect(e).toMatchObject({ awb: '59629792084', status: 'RTO IN TRANSIT', kind: 'rto', courier: 'Delhivery Surface', isReturn: false });
    expect(e!.orderRefs).toEqual(['1042', '1373900_150876814', '1373900']);
  });
  it('parses delivered, falling back to shipment_status', () => {
    const e = parseShiprocketEvent({ awb: 'X1', shipment_status: 'DELIVERED', order_id: '1043' });
    expect(e!.kind).toBe('delivered');
    expect(e!.at).toBeUndefined();
  });
  it('does not treat a delivered return shipment as delivered to the customer', () => {
    expect(parseShiprocketEvent({ awb: 'X2', current_status: 'DELIVERED', is_return: 1, order_id: '1' })!.kind).toBe('other');
  });
  it('unwraps data, and rejects bodies without a status', () => {
    expect(parseShiprocketEvent({ data: { awb: 'X3', current_status: 'RTO DELIVERED' } })!.kind).toBe('rto');
    expect(parseShiprocketEvent({ awb: 'X4' })).toBeNull();
    expect(parseShiprocketEvent(null)).toBeNull();
    expect(parseShiprocketEvent('{bad')).toBeNull();
  });
});
