/**
 * Strategy A: High-Confidence End-of-Window Maker Bot
 *
 * Role: Provide liquidity as a market maker during the last 10-30 seconds
 * of each 5-minute window when external data shows high certainty (>80%)
 *
 * Target: Place limit orders at $0.90-$0.95 for high-probability outcomes
 * Profit: Earn the spread + maker rebates
 */

import { createLogger } from '../utils/logger.js';
import type {
  MarketState,
  ExternalPriceData,
  WindowContext,
  StrategySignal,
  OrderSide,
} from '../types/index.js';
import { config } from '../config/index.js';

const logger = createLogger('StrategyA_MakerBot');

export class StrategyA_MakerBot {
  private minConfidence: number;
  private minTimeRemaining: number = 10;  // seconds
  private maxTimeRemaining: number = 30;  // seconds
  private makerPriceMin: number = 0.90;
  private makerPriceMax: number = 0.95;

  constructor() {
    this.minConfidence = 0.80; // Default, can be overridden by config
  }

  /**
   * Evaluate if a maker order should be placed
   */
  evaluate(
    market: MarketState,
    external: ExternalPriceData,
    window: WindowContext
  ): StrategySignal | null {
    // Check time window - only active in last 10-30 seconds
    if (!this.isInActiveWindow(window)) {
      return null;
    }

    // Check external confidence
    const confidence = this.calculateExternalConfidence(external);
    if (confidence < this.minConfidence) {
      logger.debug('External confidence below threshold', {
        confidence,
        threshold: this.minConfidence,
      });
      return null;
    }

    // Determine direction based on external price movement
    const direction = this.determineDirection(external);
    const side: OrderSide = direction > 0 ? 'yes' : 'no';

    // Calculate order price (favorably within the $0.90-$0.95 range)
    const price = this.calculateMakerPrice(confidence, side === 'yes' ? 1 : 0);

    // Calculate size based on confidence level
    const size = this.calculateSize(confidence);

    logger.info('Strategy A signal generated', {
      marketId: market.marketId,
      side,
      price,
      size,
      confidence,
      timeRemaining: window.timeRemaining,
    });

    return {
      strategy: 'A',
      action: 'buy',
      side,
      price,
      size,
      reason: `High confidence ${side} at window end (${Math.round(confidence * 100)}%)`,
      confidence,
      timestamp: Date.now(),
      marketId: market.marketId,
      conditionId: market.conditionId,
    };
  }

  /**
   * Check if we are in the active trading window (last 10-30 seconds)
   */
  private isInActiveWindow(window: WindowContext): boolean {
    return (
      window.isActive &&
      window.timeRemaining >= this.minTimeRemaining &&
      window.timeRemaining <= this.maxTimeRemaining
    );
  }

  /**
   * Calculate external price certainty
   * Uses momentum and 24h change to determine directional conviction
   */
  private calculateExternalConfidence(external: ExternalPriceData): number {
    // Use 24h change directly, capped at 10% per day as "high confidence"
    // For BTC, even 2-3% is significant momentum
    const changePct = Math.abs(external.change24h);

    // Scale: 10% change = 100% confidence, linear scale
    const changeConfidence = Math.min(1.0, changePct / 10.0);

    // Momentum direction check (would need price history for true momentum)
    // For now, just use the 24h change as proxy
    const momentumConfidence = changeConfidence;

    // Weighted average
    return momentumConfidence * 0.6 + changeConfidence * 0.4;
  }

  /**
   * Determine direction based on external price data
   * Positive = price going up -> YES, Negative = price going down -> NO
   */
  private determineDirection(external: ExternalPriceData): number {
    // Use both momentum and 24h change for direction
    const momentumSignal = external.change24h > 0 ? 1 : -1;
    const rsiSignal = 50; // Placeholder for actual RSI
    return momentumSignal;
  }

  /**
   * Calculate maker price based on confidence and side
   * Higher confidence -> better price (closer to $0.95)
   */
  private calculateMakerPrice(confidence: number, outcome: number): number {
    // Outcome 1 = yes (binary outcome), 0 = no
    const range = this.makerPriceMax - this.makerPriceMin;
    const confidenceBonus = confidence * 0.5; // Up to 50% of range
    return this.makerPriceMin + range * (1 - confidenceBonus);
  }

  /**
   * Calculate position size based on confidence
   * Higher confidence -> larger position
   */
  private calculateSize(confidence: number): number {
    // Scale between 10% and 100% of max position
    const baseSize = 10;
    const maxSize = config.risk.maxPositionSize;
    return Math.round(baseSize + (maxSize - baseSize) * confidence);
  }

  /**
   * Set minimum confidence threshold
   */
  setMinConfidence(confidence: number): void {
    this.minConfidence = Math.max(0, Math.min(1, confidence));
  }

  /**
   * Set active time window
   */
  setActiveWindow(minSeconds: number, maxSeconds: number): void {
    this.minTimeRemaining = minSeconds;
    this.maxTimeRemaining = maxSeconds;
  }
}
