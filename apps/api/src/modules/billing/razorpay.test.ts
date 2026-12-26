import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validSignature } from './razorpay';

const sign = (text: string, secret: string) =>
  createHmac('sha256', secret).update(text).digest('hex');

describe('validSignature', () => {
  it('accepts the right signature only', () => {
    const good = sign('order_1|pay_1', 'secret');
    expect(validSignature('order_1|pay_1', good, 'secret')).toBe(true);
    expect(validSignature('order_1|pay_2', good, 'secret')).toBe(false);
    expect(validSignature('order_1|pay_1', good, 'other')).toBe(false);
    expect(validSignature('order_1|pay_1', 'short', 'secret')).toBe(false);
  });

  it('never accepts anything without a secret', () => {
    expect(validSignature('x', sign('x', ''), '')).toBe(false);
  });
});
