/**
 * Execution tests
 */

import { RiskManager } from '../src/execution/RiskManager.js';
import { OrderManager } from '../src/execution/OrderManager.js';
import type { Position, WindowContext } from '../src/types/index.js';

describe('Risk Manager', () => {
  let riskManager: RiskManager;

  beforeEach(() => {
    riskManager = new RiskManager();
  });

  describe('Position limits', () => {
    it('should allow order within limits', () => {
      const status = riskManager.canPlaceOrder(50, 0.95, 'market-1');
      expect(status.canPlaceOrder).toBe(true);
    });

    it('should reject order exceeding max position size', () => {
      const status = riskManager.canPlaceOrder(150, 0.95, 'market-1');
      expect(status.canPlaceOrder).toBe(false);
      expect(status.reason).toContain('Position size limit');
    });

    it('should reject order exceeding total exposure', () => {
      // First order - update position to use most of exposure
      const position1: Position = {
        marketId: 'market-1',
        side: 'yes',
        size: 900,
        entryPrice: 1.0,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };
      riskManager.updatePosition(position1);

      // Second order should be rejected due to total exposure limit (900 + 190 > 1000)
      const status = riskManager.canPlaceOrder(200, 0.95, 'market-2');
      expect(status.canPlaceOrder).toBe(false);
      expect(status.reason).toContain('Total exposure limit');
    });
  });

  describe('Time-based liquidation', () => {
    it('should flag position for liquidation near window end', () => {
      const position: Position = {
        marketId: 'test-market',
        side: 'yes',
        size: 50,
        entryPrice: 0.95,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 10000,
      };

      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 290000,
        endTime: Date.now() + 10000,
        timeRemaining: 10,
        isActive: true,
      };

      const shouldLiquidate = riskManager.shouldLiquidate(position, window);
      expect(shouldLiquidate).toBe(true);
    });

    it('should not flag position with ample time remaining', () => {
      const position: Position = {
        marketId: 'test-market',
        side: 'yes',
        size: 50,
        entryPrice: 0.95,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };

      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 180000,
        endTime: Date.now() + 120000,
        timeRemaining: 120,
        isActive: true,
      };

      const shouldLiquidate = riskManager.shouldLiquidate(position, window);
      expect(shouldLiquidate).toBe(false);
    });
  });

  describe('Loss-based liquidation', () => {
    it('should flag position for liquidation when loss exceeds threshold', () => {
      const position: Position = {
        marketId: 'test-market',
        side: 'yes',
        size: 50,
        entryPrice: 0.95,
        unrealizedPnl: -60, // Exceeds maxLossPerTrade
        windowEndTime: Date.now() + 120000,
      };

      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 180000,
        endTime: Date.now() + 120000,
        timeRemaining: 120,
        isActive: true,
      };

      const shouldLiquidate = riskManager.shouldLiquidate(position, window);
      expect(shouldLiquidate).toBe(true);
    });
  });

  describe('Position tracking', () => {
    it('should track positions correctly', () => {
      const position: Position = {
        marketId: 'test-market',
        side: 'yes',
        size: 50,
        entryPrice: 0.95,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };

      riskManager.updatePosition(position);

      const tracked = riskManager.getPosition('test-market');
      expect(tracked).not.toBeNull();
      expect(tracked!.size).toBe(50);
    });

    it('should calculate total exposure correctly', () => {
      const position1: Position = {
        marketId: 'market-1',
        side: 'yes',
        size: 50,
        entryPrice: 0.90,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };

      const position2: Position = {
        marketId: 'market-2',
        side: 'no',
        size: 30,
        entryPrice: 0.80,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };

      riskManager.updatePosition(position1);
      riskManager.updatePosition(position2);

      const exposure = riskManager.getTotalExposure();
      expect(exposure).toBe(50 * 0.90 + 30 * 0.80);
    });
  });

  describe('Reset', () => {
    it('should clear all positions on reset', () => {
      const position: Position = {
        marketId: 'test-market',
        side: 'yes',
        size: 50,
        entryPrice: 0.95,
        unrealizedPnl: 0,
        windowEndTime: Date.now() + 120000,
      };

      riskManager.updatePosition(position);
      expect(riskManager.getPosition('test-market')).not.toBeNull();

      riskManager.reset();
      expect(riskManager.getPosition('test-market')).toBeNull();
      expect(riskManager.getTotalExposure()).toBe(0);
    });
  });
});

describe('Order Manager', () => {
  let orderManager: OrderManager;

  beforeEach(() => {
    orderManager = new OrderManager();
  });

  describe('Order placement structure', () => {
    it('should track placed orders', async () => {
      // Note: This is a mock test - actual API calls would need integration testing
      const orders = orderManager.getTrackedOrders();
      expect(Array.isArray(orders)).toBe(true);
    });

    it('should report open orders count', () => {
      const count = orderManager.getOpenOrdersCount();
      expect(typeof count).toBe('number');
    });
  });

  describe('Order cleanup', () => {
    it('should cleanup old orders', () => {
      orderManager.cleanupOldOrders(0); // Immediate cleanup
      // Test passes if no error thrown
    });
  });
});
