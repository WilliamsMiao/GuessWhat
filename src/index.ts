/**
 * Polymarket BTC Trading Bot - Main Entry Point
 *
 * Architecture: Dual-strategy parallel, single brain decision
 * Layers: Data Ingestion → Strategy Engine → Execution & Risk Management
 */

import { createLogger, logger } from './utils/logger.js';
import { config, isConfigured } from './config/index.js';
import { DataIngestionLayer } from './data/DataIngestionLayer.js';
import { StrategyEngine } from './strategy/StrategyEngine.js';
import { ExecutionLayer } from './execution/ExecutionLayer.js';
import { AutoSettlement } from './settlement/AutoSettlement.js';
import type { MarketUpdateEvent, WindowContext } from './types/index.js';

// Create module loggers
const dataLogger = createLogger('DataLayer');
const strategyLogger = createLogger('StrategyEngine');
const executionLogger = createLogger('ExecutionLayer');
const settlementLogger = createLogger('Settlement');

class TradingBot {
  private dataLayer: DataIngestionLayer;
  private strategyEngine: StrategyEngine;
  private executionLayer: ExecutionLayer;
  private autoSettlement: AutoSettlement;

  private isRunning: boolean = false;
  private marketIds: string[] = [];

  constructor() {
    // Initialize all layers
    this.dataLayer = new DataIngestionLayer();
    this.strategyEngine = new StrategyEngine();
    this.executionLayer = new ExecutionLayer();
    this.autoSettlement = new AutoSettlement();

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Data Layer → Strategy Engine
    this.dataLayer.on('marketUpdate', (event: MarketUpdateEvent) => {
      this.handleMarketUpdate(event);
    });

    this.dataLayer.on('externalPrice', (price) => {
      dataLogger.debug('External price update', { price: price.price });
    });

    // Execution Layer events
    this.executionLayer.on('orderExecuted', (result) => {
      executionLogger.info('Order executed', {
        orderId: result.orderId,
        strategy: result.signal.strategy,
        filledSize: result.filledSize,
        fillPrice: result.fillPrice,
      });
    });

    this.executionLayer.on('orderFailed', (result) => {
      executionLogger.error('Order failed', {
        strategy: result.signal.strategy,
        error: result.error,
      });
    });

    this.executionLayer.on('orderBlocked', (result) => {
      executionLogger.warn('Order blocked by risk', {
        strategy: result.signal.strategy,
        reason: result.reason,
      });
    });

    this.executionLayer.on('positionLiquidated', (result) => {
      executionLogger.info('Position liquidated', {
        marketId: result.position.marketId,
        closePrice: result.closePrice,
      });
    });

    // Settlement events
    this.autoSettlement.on('settlementComplete', (result) => {
      settlementLogger.info('Settlement complete', {
        marketId: result.marketId,
        windowIndex: result.windowIndex,
        winningSide: result.winningSide,
        amount: result.amount,
      });
    });

    this.autoSettlement.on('settlementFailed', (result) => {
      settlementLogger.error('Settlement failed', {
        marketId: result.marketId,
        windowIndex: result.windowIndex,
        error: result.error,
      });
    });
  }

  private handleMarketUpdate(event: MarketUpdateEvent): void {
    const { market, external, indicators, window } = event;

    // Log market update periodically (not every tick)
    if (Math.random() < 0.01) {
      dataLogger.debug('Market update', {
        marketId: market.marketId,
        price: market.currentPrice,
        windowTimeRemaining: window.timeRemaining.toFixed(1) + 's',
        externalPrice: external.price,
      });
    }

    // Process through strategy engine
    const decision = this.strategyEngine.processMarketData(
      market,
      external,
      indicators,
      window
    );

    // Execute if there's a signal
    if (decision.action === 'execute' && decision.signal) {
      strategyLogger.info('Executing signal', {
        strategy: decision.signal.strategy,
        action: decision.signal.action,
        side: decision.signal.side,
        price: decision.signal.price,
        confidence: decision.signal.confidence,
      });

      this.executionLayer.execute(decision);
    }

    // Check for positions to liquidate near window end
    if (window.timeRemaining <= config.risk.timeStopSeconds) {
      this.executionLayer.liquidatePositions(window);
    }
  }

  /**
   * Start the trading bot
   */
  async start(marketIds: string[] = []): Promise<void> {
    if (this.isRunning) {
      logger.warn('Bot is already running');
      return;
    }

    logger.info('Starting Polymarket BTC Trading Bot...');

    // Check configuration
    if (!isConfigured()) {
      logger.warn('API credentials not configured - running in read-only mode');
    }

    this.marketIds = marketIds;

    // Start data ingestion layer
    try {
      await this.dataLayer.start();

      // Subscribe to markets if provided
      if (marketIds.length > 0) {
        this.dataLayer.subscribe(marketIds);
      }

      // Start auto-settlement
      const nextWindowEnd = this.getNextWindowEnd();
      this.autoSettlement.start(nextWindowEnd);

      this.isRunning = true;
      logger.info('Bot started successfully', {
        subscribedMarkets: marketIds.length,
        nextWindowEnd: new Date(nextWindowEnd).toISOString(),
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to start bot', { error: errorMessage });
      throw error;
    }
  }

  /**
   * Stop the trading bot
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      logger.warn('Bot is not running');
      return;
    }

    logger.info('Stopping Polymarket BTC Trading Bot...');

    // Stop all layers
    this.autoSettlement.stop();
    this.dataLayer.stop();

    // Cancel all open orders
    await this.executionLayer.cancelAllOrders();

    this.isRunning = false;
    logger.info('Bot stopped');
  }

  /**
   * Get bot status
   */
  getStatus(): {
    running: boolean;
    positions: number;
    openOrders: number;
    totalExposure: number;
    signalStats: {
      totalSignals: number;
      byStrategy: Record<string, number>;
      avgConfidence: number;
    };
  } {
    return {
      running: this.isRunning,
      positions: this.executionLayer.getPositions().length,
      openOrders: this.executionLayer.getOpenOrdersCount(),
      totalExposure: this.executionLayer.getTotalExposure(),
      signalStats: this.strategyEngine.getSignalStats(),
    };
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
}

// Main entry point
async function main(): Promise<void> {
  // Parse command line arguments
  const args = process.argv.slice(2);
  const marketIds = args.filter((arg) => !arg.startsWith('--'));

  // Create bot instance
  const bot = new TradingBot();

  // Handle graceful shutdown
  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    await bot.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    // Start the bot
    await bot.start(marketIds);

    // Log status periodically
    setInterval(() => {
      const status = bot.getStatus();
      logger.debug('Bot status', status);
    }, 60000); // Every minute

  } catch (error) {
    logger.error('Fatal error', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    process.exit(1);
  }
}

// Export for testing
export { TradingBot };

// Run if this is the main module
main().catch((error) => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
