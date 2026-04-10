/**
 * Strategy Engine - The "Single Brain" Decision Center
 *
 * Orchestrates both Strategy A and Strategy B, collecting all signals
 * and making unified execution decisions
 */

import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger.js';
import { StrategyA_MakerBot } from './StrategyA_MakerBot.js';
import { StrategyB_SniperBot } from './StrategyB_SniperBot.js';
import type {
  MarketState,
  ExternalPriceData,
  TechnicalIndicators,
  WindowContext,
  StrategySignal,
  ExecutionDecision,
  StrategyType,
} from '../types/index.js';

const logger = createLogger('StrategyEngine');

export class StrategyEngine extends EventEmitter {
  private strategyA: StrategyA_MakerBot;
  private strategyB: StrategyB_SniperBot;

  // Signal history for analysis
  private signalHistory: StrategySignal[] = [];
  private maxHistorySize = 100;

  // Latest signals for quick access
  private latestSignalA: StrategySignal | null = null;
  private latestSignalB: StrategySignal | null = null;

  // Cooldown tracking to prevent overtrading
  private lastExecutionTime: Map<StrategyType, number> = new Map();
  private minExecutionIntervalMs = 5000; // 5 seconds between same-strategy trades

  constructor() {
    super();
    this.strategyA = new StrategyA_MakerBot();
    this.strategyB = new StrategyB_SniperBot();
  }

  /**
   * Main entry point - process market data and generate execution decision
   */
  processMarketData(
    market: MarketState,
    external: ExternalPriceData,
    indicators: TechnicalIndicators,
    window: WindowContext
  ): ExecutionDecision {
    // Evaluate both strategies
    const signalA = this.strategyA.evaluate(market, external, window);
    const signalB = this.strategyB.evaluate(market, indicators);

    // Store latest signals
    if (signalA) {
      this.latestSignalA = signalA;
      this.addToHistory(signalA);
    }
    if (signalB) {
      this.latestSignalB = signalB;
      this.addToHistory(signalB);
    }

    // Priority: Strategy A (higher confidence) first, then Strategy B
    // Strategy A has >80% confidence threshold, so it takes precedence
    if (signalA && signalA.confidence >= 0.80) {
      if (this.canExecute('A')) {
        logger.info('Strategy A signal selected for execution', {
          confidence: signalA.confidence,
          price: signalA.price,
          size: signalA.size,
        });
        this.lastExecutionTime.set('A', Date.now());
        return { action: 'execute', signal: signalA };
      }
    }

    if (signalB) {
      if (this.canExecute('B')) {
        logger.info('Strategy B signal selected for execution', {
          confidence: signalB.confidence,
          price: signalB.price,
          size: signalB.size,
        });
        this.lastExecutionTime.set('B', Date.now());
        return { action: 'execute', signal: signalB };
      }
    }

    // Hold - no actionable signals
    return { action: 'hold' };
  }

  /**
   * Check if we can execute a strategy (cooldown check)
   */
  private canExecute(strategy: StrategyType): boolean {
    const lastExec = this.lastExecutionTime.get(strategy);
    if (!lastExec) return true;

    const elapsed = Date.now() - lastExec;
    if (elapsed < this.minExecutionIntervalMs) {
      logger.debug(`Strategy ${strategy} in cooldown`, {
        elapsedMs: elapsed,
        minRequired: this.minExecutionIntervalMs,
      });
      return false;
    }

    return true;
  }

  /**
   * Add signal to history
   */
  private addToHistory(signal: StrategySignal): void {
    this.signalHistory.push(signal);
    if (this.signalHistory.length > this.maxHistorySize) {
      this.signalHistory.shift();
    }
  }

  /**
   * Get recent signals for a strategy
   */
  getRecentSignals(strategy: StrategyType, count: number = 10): StrategySignal[] {
    return this.signalHistory
      .filter((s) => s.strategy === strategy)
      .slice(-count);
  }

  /**
   * Get latest signal for each strategy
   */
  getLatestSignals(): { strategyA: StrategySignal | null; strategyB: StrategySignal | null } {
    return {
      strategyA: this.latestSignalA,
      strategyB: this.latestSignalB,
    };
  }

  /**
   * Get signal history statistics
   */
  getSignalStats(): {
    totalSignals: number;
    byStrategy: Record<StrategyType, number>;
    avgConfidence: number;
  } {
    const byStrategy: Record<StrategyType, number> = { A: 0, B: 0 };
    let totalConfidence = 0;

    for (const signal of this.signalHistory) {
      byStrategy[signal.strategy]++;
      totalConfidence += signal.confidence;
    }

    return {
      totalSignals: this.signalHistory.length,
      byStrategy,
      avgConfidence: this.signalHistory.length > 0
        ? totalConfidence / this.signalHistory.length
        : 0,
    };
  }

  /**
   * Clear signal history
   */
  clearHistory(): void {
    this.signalHistory = [];
    this.latestSignalA = null;
    this.latestSignalB = null;
    logger.info('Signal history cleared');
  }

  /**
   * Set cooldown interval for execution
   */
  setExecutionCooldown(ms: number): void {
    this.minExecutionIntervalMs = ms;
  }
}
