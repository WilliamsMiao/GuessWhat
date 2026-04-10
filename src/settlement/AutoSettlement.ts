/**
 * Auto Settlement Module
 * Handles automatic redemption of winning positions after each 5-minute window
 */

import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger.js';
import type { Position, SettlementResult, OrderSide } from '../types/index.js';

const logger = createLogger('AutoSettlement');

// Placeholder for Polymarket settlement API
interface SettlementAPI {
  getWindowResult(marketId: string, windowIndex: number): Promise<OrderSide | null>;
  redeemShares(marketId: string, side: OrderSide, size: number): Promise<number>;
}

class MockSettlementAPI implements SettlementAPI {
  async getWindowResult(marketId: string, windowIndex: number): Promise<OrderSide | null> {
    // In production, call Polymarket API to get actual window result
    logger.debug('Fetching window result', { marketId, windowIndex });
    // Mock: randomly return yes or no
    return Math.random() > 0.5 ? 'yes' : 'no';
  }

  async redeemShares(marketId: string, side: OrderSide, size: number): Promise<number> {
    // In production, call Polymarket API to redeem shares
    logger.debug('Redeeming shares', { marketId, side, size });
    // Mock: return amount based on winning (1.0) or losing (0.0)
    return size * 1.0; // Simplified
  }
}

export class AutoSettlement extends EventEmitter {
  private api: SettlementAPI;
  private settlementQueue: Map<string, number> = new Map(); // marketId -> windowIndex
  private checkIntervalMs: number = 1000;
  private checkInterval: NodeJS.Timeout | null = null;
  private lastSettledWindow: Map<string, number> = new Map();

  constructor(api?: SettlementAPI) {
    super();
    this.api = api ?? new MockSettlementAPI();
  }

  /**
   * Start automatic settlement checking
   */
  start(windowEndsAt: number): void {
    // Calculate ms until next window end
    const msUntilEnd = windowEndsAt - Date.now();

    // Schedule settlement check shortly after window end
    const msUntilCheck = msUntilEnd + 5000; // 5 seconds after window end

    logger.info('Scheduling settlement check', {
      windowEndsAt: new Date(windowEndsAt).toISOString(),
      checkInMs: msUntilCheck,
    });

    // Clear any existing interval
    if (this.checkInterval) {
      clearTimeout(this.checkInterval);
    }

    // Schedule the settlement check
    this.checkInterval = setTimeout(() => {
      this.checkAndSettle().catch((err) => {
        logger.error('Settlement check failed', { error: err.message });
      });
    }, msUntilCheck);
  }

  /**
   * Check and settle completed windows
   */
  async checkAndSettle(): Promise<void> {
    const now = Date.now();

    for (const [marketId, windowIndex] of this.settlementQueue) {
      const lastSettled = this.lastSettledWindow.get(marketId) ?? -1;

      if (windowIndex > lastSettled) {
        await this.settleWindow(marketId, windowIndex);
        this.lastSettledWindow.set(marketId, windowIndex);
      }
    }

    // Reschedule for next window
    const nextWindowEnd = this.getNextWindowEnd(now);
    this.start(nextWindowEnd);
  }

  /**
   * Settle a specific window
   */
  async settleWindow(marketId: string, windowIndex: number): Promise<SettlementResult> {
    logger.info('Settling window', { marketId, windowIndex });

    try {
      // Get the window result (which side won)
      const winningSide = await this.api.getWindowResult(marketId, windowIndex);

      if (!winningSide) {
        const result: SettlementResult = {
          marketId,
          windowIndex,
          winningSide: 'yes', // Default
          ourPosition: null,
          settled: false,
          amount: 0,
          error: 'Could not determine window result',
        };
        this.emit('settlementComplete', result);
        return result;
      }

      // In production, we would:
      // 1. Look up our positions for this market
      // 2. Determine if we have any winning shares
      // 3. Call redeemShares for winning positions

      // Mock: simulate redemption
      const amount = await this.api.redeemShares(marketId, winningSide, 0);

      const result: SettlementResult = {
        marketId,
        windowIndex,
        winningSide,
        ourPosition: null,
        settled: true,
        amount,
      };

      logger.info('Window settled', {
        marketId,
        windowIndex,
        winningSide,
        amount,
      });

      this.emit('settlementComplete', result);
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Settlement failed', { marketId, windowIndex, error: errorMessage });

      const result: SettlementResult = {
        marketId,
        windowIndex,
        winningSide: 'yes',
        ourPosition: null,
        settled: false,
        amount: 0,
        error: errorMessage,
      };

      this.emit('settlementFailed', result);
      return result;
    }
  }

  /**
   * Queue a window for settlement
   */
  queueWindow(marketId: string, windowIndex: number): void {
    this.settlementQueue.set(marketId, windowIndex);
    logger.debug('Window queued for settlement', { marketId, windowIndex });
  }

  /**
   * Get next 5-minute window end timestamp
   */
  private getNextWindowEnd(fromTime: number = Date.now()): number {
    const minutes = Math.floor(fromTime / 60000);
    const remainder = minutes % 5;
    const nextWindowEndMinutes = minutes + (5 - remainder);
    return nextWindowEndMinutes * 60000;
  }

  /**
   * Stop auto-settlement
   */
  stop(): void {
    if (this.checkInterval) {
      clearTimeout(this.checkInterval);
      this.checkInterval = null;
    }
    logger.info('Auto settlement stopped');
  }

  /**
   * Get last settled window for a market
   */
  getLastSettledWindow(marketId: string): number | null {
    return this.lastSettledWindow.get(marketId) ?? null;
  }

  /**
   * Clear settlement queue
   */
  clearQueue(): void {
    this.settlementQueue.clear();
  }
}
