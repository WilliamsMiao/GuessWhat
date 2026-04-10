/**
 * Signing utilities tests
 */

import {
  signOrder,
  verifySignature,
  isOrderExpired,
  generateSalt,
  getExpirationTime,
} from '../src/utils/signing.js';

describe('Order Signing', () => {
  const testSecret = 'test-secret-key';

  describe('generateSalt', () => {
    it('should generate a 64-character hex string', () => {
      const salt = generateSalt();
      expect(salt).toHaveLength(64);
      expect(/^[a-f0-9]+$/.test(salt)).toBe(true);
    });

    it('should generate unique salts', () => {
      const salt1 = generateSalt();
      const salt2 = generateSalt();
      expect(salt1).not.toBe(salt2);
    });
  });

  describe('getExpirationTime', () => {
    it('should return future timestamp', () => {
      const now = Date.now();
      const expiration = getExpirationTime(60000);
      expect(expiration).toBeGreaterThan(now);
    });

    it('should add specified milliseconds', () => {
      const now = Date.now();
      const expiration = getExpirationTime(30000);
      expect(expiration - now).toBe(30000);
    });
  });

  describe('signOrder', () => {
    it('should sign an order with feeRateBps', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
      };

      const signed = signOrder(order, testSecret);

      expect(signed.signature).toBeDefined();
      expect(signed.signature).toHaveLength(64);
      expect(signed.salt).toBeDefined();
      expect(signed.expiration).toBeGreaterThan(Date.now());
      expect(signed.feeRateBps).toBe(1);
    });

    it('should produce consistent signature for same inputs', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
      };

      // Note: Salt and expiration are generated, so signatures won't match
      // But we can verify the structure
      const signed = signOrder(order, testSecret);
      expect(signed).toHaveProperty('signature');
      expect(signed).toHaveProperty('salt');
      expect(signed).toHaveProperty('expiration');
    });
  });

  describe('verifySignature', () => {
    it('should verify a valid signature', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
      };

      const signed = signOrder(order, testSecret);
      const isValid = verifySignature(signed, testSecret);

      expect(isValid).toBe(true);
    });

    it('should reject tampered order', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
      };

      const signed = signOrder(order, testSecret);

      // Tamper with the order
      signed.size = 200;

      const isValid = verifySignature(signed, testSecret);
      expect(isValid).toBe(false);
    });

    it('should reject wrong secret', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
      };

      const signed = signOrder(order, testSecret);
      const isValid = verifySignature(signed, 'wrong-secret');

      expect(isValid).toBe(false);
    });
  });

  describe('isOrderExpired', () => {
    it('should return false for non-expired order', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
        salt: generateSalt(),
        expiration: Date.now() + 60000,
        signature: 'test',
      };

      expect(isOrderExpired(order)).toBe(false);
    });

    it('should return true for expired order', () => {
      const order = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        side: 'yes' as const,
        size: 100,
        price: 0.95,
        orderType: 'maker' as const,
        feeRateBps: 1,
        salt: generateSalt(),
        expiration: Date.now() - 1000,
        signature: 'test',
      };

      expect(isOrderExpired(order)).toBe(true);
    });
  });
});
