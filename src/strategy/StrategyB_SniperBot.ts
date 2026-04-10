/**
 * Strategy B: High-Odds Contrarian Sniper Bot
 *
 * Role: Act as a "sniper" to capture extreme mispricings
 * Trigger conditions:
 *   1. External RSI shows oversold (<30) or overbought (>70) OR divergence signal
 *   2. Polymarket order book shows extreme pricing (<$0.10 or >$0.90)
 *
 * Logic: Market panic/pr euphoria creates opportunity
 * Position size: Minimal (high risk/reward only)
 */

import { createLogger } from '../utils/logger.js';
import type {
  MarketState,
  TechnicalIndicators,
  StrategySignal,
  OrderSide,
  OrderAction,
} from '../types/index.js';
import { config } from '../config/index.js';

const logger = createLogger('StrategyB_SniperBot');

interface SniperConfig {
  rsiOverbought: number;
  rsiOversold: number;
  extremePriceThreshold: number;
  maxPositionSize: number;
}

const DEFAULT_CONFIG: SniperConfig = {
  rsiOverbought: 70,
  rsiOversold: 30,
  extremePriceThreshold: 0.10,  // Price below 10 cents or above 90 cents
  maxPositionSize: 10,           // Minimal position size for sniper
};

export class StrategyB_SniperBot {
  private config: SniperConfig;

  constructor(config: Partial<SniperConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Evaluate if a sniper opportunity exists
   */
  evaluate(
    market: MarketState,
    indicators: TechnicalIndicators
  ): StrategySignal | null {
    // Check for extreme pricing in order book
    const extremeSignal = this.checkExtremePricing(market);
    if (!extremeSignal) {
      return null;
    }

    // Check for technical indicator signal
    const indicatorSignal = this.checkTechnicalSignal(indicators);
    if (!indicatorSignal) {
      return null;
    }

    // Both conditions must be met for a sniper signal
    const { side, action } = extremeSignal;
    const confidence = this.calculateConfidence(market, indicators, side);

    const size = this.calculateSize();

    logger.info('Strategy B sniper signal generated', {
      marketId: market.marketId,
      side,
      action,
      price: market.currentPrice,
      size,
      confidence,
      rsi: indicators.rsi,
      momentum: indicators.momentum,
      divergence: indicators.divergence,
    });

    return {
      strategy: 'B',
      action,
      side,
      price: market.currentPrice,
      size,
      reason: `Sniper: Extreme pricing (${market.currentPrice.toFixed(3)}) + ${indicatorSignal} (RSI=${indicators.rsi.toFixed(1)})`,
      confidence,
      timestamp: Date.now(),
      marketId: market.marketId,
      conditionId: market.conditionId,
    };
  }

  /**
   * Check if order book shows extreme pricing
   */
  private checkExtremePricing(market: MarketState): { side: OrderSide; action: OrderAction } | null {
    const price = market.currentPrice;

    // Price below 10 cents = extremely cheap = potential buy (mean reversion)
    if (price < this.config.extremePriceThreshold) {
      return { side: 'yes', action: 'buy' };
    }

    // Price above 90 cents = extremely expensive = potential sell
    if (price > (1 - this.config.extremePriceThreshold)) {
      return { side: 'no', action: 'sell' };
    }

    return null;
  }

  /**
   * Check if technical indicators suggest reversal
   */
  private checkTechnicalSignal(indicators: TechnicalIndicators): string | null {
    // Oversold + rising = bullish reversal
    if (indicators.rsi < this.config.rsiOversold && indicators.momentum > 0) {
      return 'oversold_reversal';
    }

    // Overbought + falling = bearish reversal
    if (indicators.rsi > this.config.rsiOverbought && indicators.momentum < 0) {
      return 'overbought_reversal';
    }

    // Divergence is a strong signal regardless of RSI level
    if (indicators.divergence) {
      return 'divergence';
    }

    return null;
  }

  /**
   * Calculate confidence based on multiple factors
   * Strategy B has lower base confidence (high risk/reward)
   */
  private calculateConfidence(
    market: MarketState,
    indicators: TechnicalIndicators,
    side: OrderSide
  ): number {
    // Base confidence is lower for sniper strategy
    let confidence = 0.15;

    // More extreme pricing = higher confidence
    if (market.currentPrice < 0.05) {
      confidence += 0.10;
    } else if (market.currentPrice < 0.10) {
      confidence += 0.05;
    }

    // RSI extremity adds confidence
    const rsiDistance = side === 'yes'
      ? indicators.rsi - this.config.rsiOversold
      : this.config.rsiOverbought - indicators.rsi;

    confidence += Math.min(0.10, Math.abs(rsiDistance) / 100);

    // Divergence is a strong confirmation
    if (indicators.divergence) {
      confidence += 0.05;
    }

    // Cap at reasonable level for this strategy
    return Math.min(0.30, confidence);
  }

  /**
   * Calculate position size - always minimal for sniper
   */
  private calculateSize(): number {
    return this.config.maxPositionSize;
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<SniperConfig>): void {
    this.config = { ...this.config, ...config };
  }
}
