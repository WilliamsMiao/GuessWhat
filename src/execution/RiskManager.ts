/**
 * Risk Manager
 * Handles position limits, exposure tracking, and emergency liquidation
 */

import { createLogger } from '../utils/logger.js';
import type { Position, WindowContext, RiskStatus, RiskLimits } from '../types/index.js';
import { config } from '../config/index.js';

const logger = createLogger('RiskManager');

export class RiskManager {
  private limits: RiskLimits;
  private positions: Map<string, Position> = new Map();
  private totalExposure: number = 0;

  constructor() {
    this.limits = config.risk;
  }

  /**
   * Check if a new order can be placed given current positions
   */
  canPlaceOrder(size: number, price: number, marketId: string): RiskStatus {
    const positionValue = size * price;
    const currentPosition = this.positions.get(marketId);

    // Check total exposure
    if (this.totalExposure + positionValue > this.limits.maxTotalExposure) {
      return {
        canPlaceOrder: false,
        currentExposure: this.totalExposure,
        reason: `Total exposure limit exceeded: ${this.totalExposure + positionValue} > ${this.limits.maxTotalExposure}`,
      };
    }

    // Check position size limit
    const existingSize = currentPosition?.size ?? 0;
    if (size + existingSize > this.limits.maxPositionSize) {
      return {
        canPlaceOrder: false,
        currentExposure: this.totalExposure,
        reason: `Position size limit exceeded: ${size + existingSize} > ${this.limits.maxPositionSize}`,
      };
    }

    return {
      canPlaceOrder: true,
      currentExposure: this.totalExposure,
    };
  }

  /**
   * Check if a position should be liquidated based on time
   */
  shouldLiquidate(position: Position, window: WindowContext): boolean {
    // Time-based stop: force close X seconds before window end
    if (window.timeRemaining <= this.limits.timeStopSeconds) {
      logger.info('Time stop triggered', {
        marketId: position.marketId,
        timeRemaining: window.timeRemaining,
        threshold: this.limits.timeStopSeconds,
      });
      return true;
    }

    // Check for maximum loss per trade
    if (position.unrealizedPnl < -this.limits.maxLossPerTrade) {
      logger.info('Loss stop triggered', {
        marketId: position.marketId,
        unrealizedPnl: position.unrealizedPnl,
        threshold: -this.limits.maxLossPerTrade,
      });
      return true;
    }

    return false;
  }

  /**
   * Get all positions that should be liquidated
   */
  getPositionsToLiquidate(window: WindowContext): Position[] {
    const toLiquidate: Position[] = [];

    for (const position of this.positions.values()) {
      if (this.shouldLiquidate(position, window)) {
        toLiquidate.push(position);
      }
    }

    return toLiquidate;
  }

  /**
   * Update position after a fill
   */
  updatePosition(position: Position): void {
    const existing = this.positions.get(position.marketId);

    if (!existing) {
      // New position
      this.positions.set(position.marketId, position);
      this.totalExposure += position.size * position.entryPrice;
    } else {
      // Update existing position (average in)
      const totalSize = existing.size + position.size;
      const avgPrice =
        (existing.size * existing.entryPrice + position.size * position.entryPrice) /
        totalSize;

      const updated: Position = {
        ...existing,
        size: totalSize,
        entryPrice: avgPrice,
        unrealizedPnl: this.calculateUnrealizedPnl(
          { ...existing, size: totalSize, entryPrice: avgPrice },
          position.marketId
        ),
      };

      this.positions.set(position.marketId, updated);
      this.totalExposure =
        (this.totalExposure - existing.size * existing.entryPrice) +
        updated.size * updated.entryPrice;
    }

    logger.debug('Position updated', {
      marketId: position.marketId,
      size: position.size,
      totalExposure: this.totalExposure,
    });
  }

  /**
   * Remove a position (after settlement or liquidation)
   */
  removePosition(marketId: string): Position | null {
    const position = this.positions.get(marketId);
    if (position) {
      this.totalExposure -= position.size * position.entryPrice;
      this.positions.delete(marketId);
      logger.debug('Position removed', { marketId, totalExposure: this.totalExposure });
    }
    return position ?? null;
  }

  /**
   * Calculate unrealized PnL for a position
   */
  private calculateUnrealizedPnl(position: Position, marketId: string): number {
    // This would be calculated based on current market price
    // Placeholder - actual implementation depends on market data
    return 0;
  }

  /**
   * Get current position for a market
   */
  getPosition(marketId: string): Position | null {
    return this.positions.get(marketId) ?? null;
  }

  /**
   * Get all current positions
   */
  getAllPositions(): Position[] {
    return Array.from(this.positions.values());
  }

  /**
   * Get total exposure
   */
  getTotalExposure(): number {
    return this.totalExposure;
  }

  /**
   * Update risk limits
   */
  updateLimits(limits: Partial<RiskLimits>): void {
    this.limits = { ...this.limits, ...limits };
    logger.info('Risk limits updated', {
      maxPositionSize: this.limits.maxPositionSize,
      maxTotalExposure: this.limits.maxTotalExposure,
      maxLossPerTrade: this.limits.maxLossPerTrade,
      timeStopSeconds: this.limits.timeStopSeconds,
    });
  }

  /**
   * Reset all positions (for testing or account reset)
   */
  reset(): void {
    this.positions.clear();
    this.totalExposure = 0;
    logger.info('Risk manager reset');
  }
}
