import { describe, expect, it } from 'vitest';
import { offerWithoutCode } from './offer';

describe('offerWithoutCode', () => {
  it('drops the coupon code and keeps the mechanic', () => {
    expect(offerWithoutCode('Buy 1 Get 1 FREE. Use Code: OMG')).toBe('Buy 1 Get 1 FREE');
    expect(offerWithoutCode('Flat 30% off with code GLOW30')).toBe('Flat 30% off');
    expect(offerWithoutCode('Extra 10% off | Use coupon code SAVE10')).toBe('Extra 10% off');
  });
  it('leaves offers without a code alone', () => {
    expect(offerWithoutCode('Buy 1, Get 1 FREE')).toBe('Buy 1, Get 1 FREE');
    expect(offerWithoutCode('Free shipping on orders above ₹499')).toBe('Free shipping on orders above ₹499');
  });
});
