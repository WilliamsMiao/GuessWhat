/**
 * Execution Layer
 * Coordinates order execution with risk management
 */

import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger.js';
import { OrderManager } from './OrderManager.js';
import { RiskManager } from './RiskManager.js';
import type {
  ExecutionDecision,
  StrategySignal,
  OrderSide,
  Position,
  WindowContext,
} from '../types/index.js';

const logger = createLogger('ExecutionLayer');

export class ExecutionLayer extends EventEmitter {
  private orderManager: OrderManager;
  private riskManager: RiskManager;

  constructor(orderManager?: OrderManager, riskManager?: RiskManager) {
    super();
    this.orderManager = orderManager ?? new OrderManager();
    this.riskManager = riskManager ?? new RiskManager();
  }

  /**
   * Execute a trading decision
   */
  async execute(decision: ExecutionDecision): Promise<void> {
    if (decision.action !== 'execute' || !decision.signal) {
      return;
    }

    const signal = decision.signal;

    // Check risk limits
    const riskStatus = this.riskManager.canPlaceOrder(
      signal.size,
      signal.price,
      signal.marketId
    );

    if (!riskStatus.canPlaceOrder) {
      logger.warn('Order blocked by risk manager', {
        marketId: signal.marketId,
        reason: riskStatus.reason,
        currentExposure: riskStatus.currentExposure,
      });
      this.emit('orderBlocked', { signal, reason: riskStatus.reason });
      return;
    }

    // Execute based on strategy type
    if (signal.strategy === 'A') {
      await this.executeMakerOrder(signal);
    } else {
      await this.executeTakerOrder(signal);
    }
  }

  /**
   * Execute a maker order (Strategy A)
   */
  private async executeMakerOrder(signal: StrategySignal): Promise<void> {
    logger.info('Executing maker order', {
      marketId: signal.marketId,
      side: signal.side,
      price: signal.price,
      size: signal.size,
    });

    const result = await this.orderManager.placeMakerOrder(
      signal.marketId,
      signal.conditionId,
      signal.side,
      signal.size,
      signal.price
    );

    if (result.success) {
      this.emit('orderExecuted', {
        orderId: result.orderId,
        signal,
        fillPrice: result.avgFillPrice,
        filledSize: result.filledSize,
      });

      // Update position
      this.riskManager.updatePosition({
        marketId: signal.marketId,
        side: signal.side,
        size: signal.size,
        entryPrice: result.avgFillPrice ?? signal.price,
        unrealizedPnl: 0,
        windowEndTime: 0, // Will be set from context
      });
    } else {
      this.emit('orderFailed', { signal, error: result.error });
    }
  }

  /**
   * Execute a taker order (Strategy B)
   */
  private async executeTakerOrder(signal: StrategySignal): Promise<void> {
    logger.info('Executing taker order', {
      marketId: signal.marketId,
      side: signal.side,
      price: signal.price,
      size: signal.size,
    });

    const result = await this.orderManager.placeMarketOrder(
      signal.marketId,
      signal.conditionId,
      signal.side,
      signal.size
    );

    if (result.success) {
      this.emit('orderExecuted', {
        orderId: result.orderId,
        signal,
        fillPrice: result.avgFillPrice,
        filledSize: result.filledSize,
      });

      // Update position
      this.riskManager.updatePosition({
        marketId: signal.marketId,
        side: signal.side,
        size: signal.size,
        entryPrice: result.avgFillPrice ?? signal.price,
        unrealizedPnl: 0,
        windowEndTime: 0,
      });
    } else {
      this.emit('orderFailed', { signal, error: result.error });
    }
  }

  /**
   * Liquidate positions before window end
   */
  async liquidatePositions(window: WindowContext): Promise<void> {
    const positionsToLiquidate = this.riskManager.getPositionsToLiquidate(window);

    for (const position of positionsToLiquidate) {
      logger.info('Liquidating position', {
        marketId: position.marketId,
        side: position.side,
        size: position.size,
        timeRemaining: window.timeRemaining,
      });

      // Place market order to close position
      const closeSide: OrderSide = position.side === 'yes' ? 'no' : 'yes';
      const result = await this.orderManager.placeMarketOrder(
        position.marketId,
        '', // conditionId - would need to be stored
        closeSide,
        position.size
      );

      if (result.success) {
        this.riskManager.removePosition(position.marketId);
        this.emit('positionLiquidated', {
          position,
          closePrice: result.avgFillPrice,
        });
      } else {
        this.emit('liquidationFailed', {
          position,
          error: result.error,
        });
      }
    }
  }

  /**
   * Cancel all open orders
   */
  async cancelAllOrders(): Promise<void> {
    const openCount = this.orderManager.getOpenOrdersCount();
    if (openCount > 0) {
      logger.info('Cancelling all open orders', { count: openCount });
      // Would need market ID to cancel - implementation depends on tracking
    }
  }

  /**
   * Get current positions
   */
  getPositions(): Position[] {
    return this.riskManager.getAllPositions();
  }

  /**
   * Get total exposure
   */
  getTotalExposure(): number {
    return this.riskManager.getTotalExposure();
  }

  /**
   * Get open orders count
   */
  getOpenOrdersCount(): number {
    return this.orderManager.getOpenOrdersCount();
  }
}
