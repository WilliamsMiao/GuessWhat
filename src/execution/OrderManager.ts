/**
 * Order Manager
 * Handles order placement, cancellation, and tracking
 * Critical: Always includes feeRateBps in order signing
 */

import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger.js';
import { signOrder, type SignedOrder } from '../utils/signing.js';
import { retryWithBackoff } from '../utils/retry.js';
import type {
  OrderRequest,
  OrderResult,
  OrderType,
  OrderSide,
  Position,
} from '../types/index.js';
import { config } from '../config/index.js';

const logger = createLogger('OrderManager');

// Placeholder for Polymarket API calls - replace with actual SDK
interface PolymarketAPI {
  getMarketFeeRate(marketId: string): Promise<number>;
  submitOrder(order: SignedOrder): Promise<OrderResult>;
  cancelOrder(orderId: string): Promise<boolean>;
  getOrderStatus(orderId: string): Promise<OrderResult>;
}

class MockPolymarketAPI implements PolymarketAPI {
  async getMarketFeeRate(marketId: string): Promise<number> {
    // In production, call Polymarket API to get actual fee rate
    // Default to 1 bps (0.01%) for maker, higher for taker
    return 1;
  }

  async submitOrder(order: SignedOrder): Promise<OrderResult> {
    // In production, submit to Polymarket API
    logger.info('Submitting order to Polymarket', {
      orderId: order.signature.slice(0, 16),
      marketId: order.marketId,
      side: order.side,
      size: order.size,
      price: order.price,
      feeRateBps: order.feeRateBps,
    });

    // Simulate success
    return {
      success: true,
      orderId: order.signature.slice(0, 16),
      filledSize: order.size,
      avgFillPrice: order.price,
    };
  }

  async cancelOrder(orderId: string): Promise<boolean> {
    logger.info('Cancelling order', { orderId });
    return true;
  }

  async getOrderStatus(orderId: string): Promise<OrderResult> {
    return {
      success: true,
      orderId,
      filledSize: 0,
    };
  }
}

interface TrackedOrder {
  order: SignedOrder;
  status: 'pending' | 'open' | 'filled' | 'cancelled' | 'partial';
  filledSize: number;
  avgFillPrice: number;
  createdAt: number;
}

export class OrderManager extends EventEmitter {
  private api: PolymarketAPI;
  private trackedOrders: Map<string, TrackedOrder> = new Map();
  private pendingOrders: Map<string, OrderRequest> = new Map();

  constructor(api?: PolymarketAPI) {
    super();
    this.api = api ?? new MockPolymarketAPI();
  }

  /**
   * Place a new order with automatic fee rate lookup and retry
   */
  async placeOrder(request: OrderRequest): Promise<OrderResult> {
    const { marketId, side, size, price, orderType } = request;

    // Step 1: Dynamically fetch fee rate (CRITICAL for correct fee calculation)
    let feeRateBps: number;
    try {
      feeRateBps = await retryWithBackoff(
        () => this.api.getMarketFeeRate(marketId),
        { maxRetries: 3 }
      );
      logger.debug('Fetched fee rate', { marketId, feeRateBps });
    } catch (error) {
      logger.error('Failed to fetch fee rate', { marketId, error });
      return { success: false, error: 'Failed to fetch fee rate' };
    }

    // Step 2: Sign order with feeRateBps included
    const signedOrder = signOrder(
      {
        marketId,
        conditionId: request.conditionId,
        side,
        size,
        price,
        orderType,
        feeRateBps,
      },
      config.polymarket.apiSecret
    );

    // Step 3: Track order
    this.pendingOrders.set(signedOrder.signature, request);
    this.trackedOrders.set(signedOrder.signature, {
      order: signedOrder,
      status: 'pending',
      filledSize: 0,
      avgFillPrice: 0,
      createdAt: Date.now(),
    });

    // Step 4: Submit with retry
    try {
      const result = await retryWithBackoff(
        () => this.api.submitOrder(signedOrder),
        { maxRetries: 3 }
      );

      // Update tracked order
      const tracked = this.trackedOrders.get(signedOrder.signature);
      if (tracked) {
        tracked.status = result.success ? 'filled' : 'pending';
        tracked.filledSize = result.filledSize ?? 0;
        tracked.avgFillPrice = result.avgFillPrice ?? price;
      }

      this.pendingOrders.delete(signedOrder.signature);
      this.emit('orderPlaced', result);

      logger.info('Order placed', {
        orderId: result.orderId,
        marketId,
        success: result.success,
        filledSize: result.filledSize,
      });

      return result;
    } catch (error) {
      logger.error('Order placement failed', {
        marketId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      const tracked = this.trackedOrders.get(signedOrder.signature);
      if (tracked) {
        tracked.status = 'cancelled';
      }
      this.pendingOrders.delete(signedOrder.signature);

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Order placement failed',
      };
    }
  }

  /**
   * Place a market order (Taker)
   */
  async placeMarketOrder(
    marketId: string,
    conditionId: string,
    side: OrderSide,
    size: number
  ): Promise<OrderResult> {
    const request: OrderRequest = {
      marketId,
      conditionId,
      side,
      size,
      price: side === 'yes' ? 1 : 0, // Market order at current price
      orderType: 'market',
      feeRateBps: 0, // Will be fetched
    };

    return this.placeOrder(request);
  }

  /**
   * Place a limit/maker order
   */
  async placeMakerOrder(
    marketId: string,
    conditionId: string,
    side: OrderSide,
    size: number,
    price: number
  ): Promise<OrderResult> {
    const request: OrderRequest = {
      marketId,
      conditionId,
      side,
      size,
      price,
      orderType: 'maker',
      feeRateBps: 0,
    };

    return this.placeOrder(request);
  }

  /**
   * Cancel a pending order
   */
  async cancelOrder(orderId: string): Promise<boolean> {
    try {
      const result = await this.api.cancelOrder(orderId);

      // Update tracked order
      for (const [sig, tracked] of this.trackedOrders) {
        if (tracked.order.signature === orderId || sig === orderId) {
          tracked.status = 'cancelled';
          break;
        }
      }

      if (result) {
        this.emit('orderCancelled', orderId);
      }

      return result;
    } catch (error) {
      logger.error('Cancel order failed', { orderId, error });
      return false;
    }
  }

  /**
   * Cancel all open orders for a market
   */
  async cancelAllOrdersForMarket(marketId: string): Promise<number> {
    let cancelled = 0;

    for (const [sig, tracked] of this.trackedOrders) {
      if (tracked.order.marketId === marketId && tracked.status === 'open') {
        const success = await this.cancelOrder(sig);
        if (success) cancelled++;
      }
    }

    logger.info('Cancelled all orders for market', { marketId, count: cancelled });
    return cancelled;
  }

  /**
   * Get order status
   */
  getOrderStatus(orderId: string): TrackedOrder | null {
    for (const tracked of this.trackedOrders.values()) {
      if (tracked.order.signature === orderId) {
        return tracked;
      }
    }
    return null;
  }

  /**
   * Get all tracked orders
   */
  getTrackedOrders(): TrackedOrder[] {
    return Array.from(this.trackedOrders.values());
  }

  /**
   * Get open orders count
   */
  getOpenOrdersCount(): number {
    let count = 0;
    for (const tracked of this.trackedOrders.values()) {
      if (tracked.status === 'open' || tracked.status === 'pending') {
        count++;
      }
    }
    return count;
  }

  /**
   * Clean up old tracked orders
   */
  cleanupOldOrders(maxAgeMs: number = 3600000): void {
    const cutoff = Date.now() - maxAgeMs;
    for (const [sig, tracked] of this.trackedOrders) {
      if (tracked.createdAt < cutoff) {
        this.trackedOrders.delete(sig);
      }
    }
  }
}
