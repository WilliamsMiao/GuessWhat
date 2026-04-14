/**
 * Strategy B: High-Odds Contrarian Reversal Sniper Bot
 *
 * Core Philosophy: "以小博大，捕捉均值回归"
 * - Focus on REVERSAL, not YES/NO labels
 * - Only trade when price is extremely low (odds > 10:1)
 * - Must have clear reversal signal (RSI oversold or divergence)
 * - Only execute if expected value is positive
 *
 * Expected Value Formula:
 *   EV = (reversal_prob × profit) - ((1 - reversal_prob) × loss)
 *
 * Example: price = $0.05 (odds 19:1)
 *   - If reversal_prob = 10%, EV = 0.10 × $0.95 - 0.90 × $0.05 = +$0.055 ✓
 *   - Key: High odds mean even low probability reversals can be profitable
 */

import { createLogger } from '../utils/logger.js';
import type {
  MarketState,
  TechnicalIndicators,
  StrategySignal,
  OrderSide,
} from '../types/index.js';

const logger = createLogger('StrategyB_SniperBot');

interface ReversalConfig {
  maxPriceThreshold: number;   // Only trade when price < this (e.g., 0.10 = 10 cents)
  rsiOversoldThreshold: number; // RSI below this = oversold (e.g., 30)
  minExpectedValue: number;    // Only execute if EV > this (e.g., 0.001)
  maxPositionSize: number;     // Always use minimal size for sniper bets
}

const DEFAULT_CONFIG: ReversalConfig = {
  maxPriceThreshold: 0.10,     // Only trade when price < 10 cents
  rsiOversoldThreshold: 30,    // RSI < 30 = oversold
  minExpectedValue: 0.001,     // Small positive EV required
  maxPositionSize: 10,         // Minimal position (high risk/reward)
};

export class StrategyB_SniperBot {
  private config: ReversalConfig;

  constructor(config: Partial<ReversalConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Evaluate if a reversal sniper opportunity exists
   *
   * Rules:
   * 1. Price must be extremely low (< $0.10) - provides high odds
   * 2. Must have reversal signal (RSI oversold OR divergence)
   * 3. Expected value must be positive
   */
  evaluate(
    market: MarketState,
    indicators: TechnicalIndicators
  ): StrategySignal | null {
    const price = market.currentPrice;

    // Rule 1: Price must be extremely low for high odds
    if (price >= this.config.maxPriceThreshold) {
      return null;
    }

    // Rule 2: Must have reversal signal
    const reversalSignal = this.checkReversalSignal(indicators);
    if (!reversalSignal) {
      return null;
    }

    // Estimate reversal probability based on indicators
    const reversalProb = this.estimateReversalProbability(indicators, reversalSignal);

    // Rule 3: Expected value must be positive
    const expectedValue = this.calculateExpectedValue(price, reversalProb);
    if (expectedValue <= this.config.minExpectedValue) {
      logger.debug('EV too low, skipping', {
        price,
        reversalProb,
        expectedValue,
        minRequired: this.config.minExpectedValue,
      });
      return null;
    }

    const size = this.calculateSize();

    logger.info('Strategy B reversal signal generated', {
      marketId: market.marketId,
      price,
      reversalProb: (reversalProb * 100).toFixed(1) + '%',
      expectedValue: expectedValue.toFixed(4),
      trigger: reversalSignal,
      size,
    });

    // For Polymarket binary markets:
    // When price is very low (e.g., $0.05), it means NO is priced high
    // Buying at $0.05 means you're betting YES will happen (reversion)
    // The side is always 'yes' when we're doing reversal strategy
    return {
      strategy: 'B',
      action: 'buy',
      side: 'yes',  // We buy "yes" when price is low (reversal bet)
      price,
      size,
      reason: `Reversal: price=${price.toFixed(3)}, prob=${(reversalProb * 100).toFixed(1)}%, EV=${expectedValue.toFixed(4)}, trigger=${reversalSignal}`,
      confidence: reversalProb,
      timestamp: Date.now(),
      marketId: market.marketId,
      conditionId: market.conditionId,
    };
  }

  /**
   * Check for reversal signals
   * Returns the trigger type if found, null otherwise
   */
  private checkReversalSignal(indicators: TechnicalIndicators): string | null {
    // RSI oversold + momentum turning positive = bullish reversal
    if (indicators.rsi < this.config.rsiOversoldThreshold && indicators.momentum > 0) {
      return 'rsi_oversold';
    }

    // Divergence is a strong reversal signal regardless of RSI
    if (indicators.divergence) {
      return 'divergence';
    }

    // RSI deeply oversold even without momentum yet (contrarian bet)
    if (indicators.rsi < 20) {
      return 'deep_oversold';
    }

    return null;
  }

  /**
   * Estimate probability of reversal based on indicators
   * Uses conservative estimates
   */
  private estimateReversalProbability(
    indicators: TechnicalIndicators,
    trigger: string
  ): number {
    let prob = 0.10; // Base probability: 10%

    // RSI oversold adds probability
    if (trigger === 'rsi_oversold') {
      prob += 0.05; // +5% for RSI oversold + positive momentum
    }

    // Deep oversold adds some probability
    if (trigger === 'deep_oversold') {
      prob += 0.03; // +3% for extreme oversold
    }

    // Divergence is a strong signal
    if (indicators.divergence) {
      prob += 0.07; // +7% for divergence
    }

    // More extreme RSI = higher probability
    if (indicators.rsi < 20) {
      prob += 0.05; // Extra boost for RSI < 20
    } else if (indicators.rsi < this.config.rsiOversoldThreshold) {
      prob += 0.02; // Some boost for RSI < 30
    }

    // Cap at 30% (stay conservative for high-odds strategy)
    return Math.min(0.30, prob);
  }

  /**
   * Calculate expected value of the trade
   *
   * EV = (reversal_prob × profit) - ((1 - reversal_prob) × loss)
   *
   * Where:
   * - profit = 1 - price (we win when price goes to $1)
   * - loss = price (we lose our stake)
   */
  private calculateExpectedValue(price: number, reversalProb: number): number {
    const profit = 1 - price;  // If we win, we get $1 - our cost
    const loss = price;         // If we lose, we lose our stake

    const ev = (reversalProb * profit) - ((1 - reversalProb) * loss);

    return ev;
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
  updateConfig(config: Partial<ReversalConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Get current configuration
   */
  getConfig(): ReversalConfig {
    return { ...this.config };
  }
}
