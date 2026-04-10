/**
 * Data Ingestion Layer
 * Combines all WebSocket connections and provides unified data stream
 */

import { EventEmitter } from 'events';
import { createLogger } from '../utils/logger.js';
import { CLOBWebSocket } from './polymarket/CLOBWebSocket.js';
import { UserWebSocket } from './polymarket/UserWebSocket.js';
import { BinanceWebSocket } from './external/BinanceWebSocket.js';
import type {
  MarketState,
  OrderBook,
  Trade,
  ExternalPriceData,
  TechnicalIndicators,
  WindowContext,
  MarketUpdateEvent,
} from '../types/index.js';
import { config } from '../config/index.js';

const logger = createLogger('DataIngestionLayer');

export class DataIngestionLayer extends EventEmitter {
  private clobWs: CLOBWebSocket;
  private userWs: UserWebSocket;
  private binanceWs: BinanceWebSocket;

  private marketStates: Map<string, MarketState> = new Map();
  private latestExternalPrice: ExternalPriceData | null = null;
  private subscribedMarkets: string[] = [];

  // For 5-minute window management
  private currentWindowEnd: number = 0;
  private windowCheckInterval: NodeJS.Timeout | null = null;

  constructor() {
    super();

    const polymarketConfig = config.polymarket;
    const binanceConfig = config.binance;

    this.clobWs = new CLOBWebSocket(polymarketConfig.clobWsUrl);
    this.userWs = new UserWebSocket(
      polymarketConfig.userWsUrl,
      polymarketConfig.apiKey,
      polymarketConfig.apiSecret
    );
    this.binanceWs = new BinanceWebSocket(binanceConfig.wsUrl);

    this.setupEventHandlers();
    this.startWindowManager();
  }

  private setupEventHandlers(): void {
    // CLOB events
    this.clobWs.on('orderbook', (orderBook: OrderBook) => {
      this.updateMarketStateFromOrderBook(orderBook);
    });

    this.clobWs.on('trade', (trade: Trade) => {
      this.handleTrade(trade);
    });

    this.clobWs.on('price', (data: { marketId: string; price: number; timestamp: number }) => {
      this.updateMarketPrice(data.marketId, data.price, data.timestamp);
    });

    // Binance events
    this.binanceWs.on('trade', (priceData: ExternalPriceData) => {
      this.latestExternalPrice = priceData;
      this.emit('externalPrice', priceData);
      this.checkForSignals();
    });

    this.binanceWs.on('ticker', (priceData: ExternalPriceData) => {
      this.latestExternalPrice = priceData;
      this.emit('externalTicker', priceData);
    });

    // User WebSocket events
    this.userWs.on('orderUpdate', (result) => {
      this.emit('orderUpdate', result);
    });

    this.userWs.on('balanceUpdate', (balance) => {
      this.emit('balanceUpdate', balance);
    });

    this.userWs.on('positionUpdate', (positions) => {
      this.emit('positionUpdate', positions);
    });
  }

  private startWindowManager(): void {
    // Update window end time every minute
    this.windowCheckInterval = setInterval(() => {
      this.updateWindowContext();
    }, 1000);

    // Initial update
    this.updateWindowContext();
  }

  private updateWindowContext(): void {
    const now = Date.now();
    const minutes = Math.floor(now / 60000);
    const remainder = minutes % 5;
    const nextWindowEndMinutes = minutes + (5 - remainder);
    this.currentWindowEnd = nextWindowEndMinutes * 60000;
  }

  private updateMarketStateFromOrderBook(orderBook: OrderBook): void {
    const existing = this.marketStates.get(orderBook.marketId);
    const midPrice = this.calculateMidPrice(orderBook);

    const marketState: MarketState = {
      marketId: orderBook.marketId,
      conditionId: existing?.conditionId || '',
      currentPrice: existing?.currentPrice || midPrice,
      orderBook,
      windowEndTime: this.currentWindowEnd,
      lastTradePrice: existing?.lastTradePrice || midPrice,
      lastUpdateTime: orderBook.timestamp,
    };

    this.marketStates.set(orderBook.marketId, marketState);
    this.checkForSignals();
  }

  private handleTrade(trade: Trade): void {
    const existing = this.marketStates.get(trade.marketId);
    if (existing) {
      existing.lastTradePrice = trade.price;
      existing.currentPrice = trade.price;
      existing.lastUpdateTime = trade.timestamp;
    }
    this.checkForSignals();
  }

  private updateMarketPrice(marketId: string, price: number, timestamp: number): void {
    const existing = this.marketStates.get(marketId);
    if (existing) {
      existing.currentPrice = price;
      existing.lastUpdateTime = timestamp;
    }
  }

  private calculateMidPrice(orderBook: OrderBook): number {
    const bestBid = orderBook.bids[0]?.price ?? 0;
    const bestAsk = orderBook.asks[0]?.price ?? 1;
    return (bestBid + bestAsk) / 2;
  }

  private calculateIndicators(): TechnicalIndicators {
    const recentPrices = this.binanceWs.getRecentPrices();
    const momentum = this.binanceWs.getMomentum(10);

    // Simple RSI calculation
    const rsi = this.calculateSimpleRSI(recentPrices);

    // Detect divergence (price making new highs but indicator not)
    const divergence = this.detectDivergence(recentPrices);

    return {
      rsi,
      momentum,
      divergence,
    };
  }

  private calculateSimpleRSI(prices: { price: number; timestamp: number }[]): number {
    if (prices.length < 14) {
      return 50; // Neutral
    }

    const period = 14;
    const recent = prices.slice(-period);

    let gains = 0;
    let losses = 0;

    for (let i = 1; i < recent.length; i++) {
      const change = recent[i].price - recent[i - 1].price;
      if (change > 0) {
        gains += change;
      } else {
        losses += Math.abs(change);
      }
    }

    if (losses === 0) return 100;
    const avgGain = gains / period;
    const avgLoss = losses / period;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  }

  private detectDivergence(prices: { price: number; timestamp: number }[]): boolean {
    if (prices.length < 20) return false;

    // Simple divergence detection: price trending one way, RSI the other
    const recent10 = prices.slice(-10);
    const previous10 = prices.slice(-20, -10);

    const recentChange = recent10[recent10.length - 1].price - recent10[0].price;
    const previousChange = previous10[previous10.length - 1].price - previous10[0].price;

    // If price made higher highs but RSI made lower highs (bearish divergence)
    // Or price made lower lows but RSI made higher lows (bullish divergence)
    return (recentChange > 0 && previousChange > recentChange) ||
           (recentChange < 0 && previousChange < recentChange);
  }

  private checkForSignals(): void {
    if (!this.latestExternalPrice) return;

    for (const [marketId, market] of this.marketStates) {
      const windowContext = this.getWindowContext();
      const indicators = this.calculateIndicators();

      const event: MarketUpdateEvent = {
        type: 'market_update',
        market,
        external: this.latestExternalPrice,
        indicators,
        window: windowContext,
      };

      this.emit('marketUpdate', event);
    }
  }

  getWindowContext(): WindowContext {
    const now = Date.now();
    const timeRemaining = Math.max(0, (this.currentWindowEnd - now) / 1000);

    return {
      windowIndex: Math.floor(now / 300000),
      startTime: this.currentWindowEnd - 300000,
      endTime: this.currentWindowEnd,
      timeRemaining,
      isActive: timeRemaining > 0 && timeRemaining <= 300,
    };
  }

  async start(): Promise<void> {
    logger.info('Starting data ingestion layer');

    // Connect to all WebSockets
    await Promise.all([
      this.clobWs.connect().catch((err) => {
        logger.error('Failed to connect CLOB WebSocket', { error: err.message });
      }),
      this.binanceWs.connect().catch((err) => {
        logger.error('Failed to connect Binance WebSocket', { error: err.message });
      }),
    ]);

    // User WebSocket requires API credentials
    if (config.polymarket.apiKey && config.polymarket.apiSecret) {
      await this.userWs.connect().catch((err) => {
        logger.warn('Failed to connect User WebSocket (non-critical)', { error: err.message });
      });
    } else {
      logger.warn('No API credentials provided - User WebSocket will not be connected');
    }

    // Subscribe to markets if any are configured
    if (this.subscribedMarkets.length > 0) {
      this.subscribe(this.subscribedMarkets);
    }

    logger.info('Data ingestion layer started');
  }

  subscribe(marketIds: string[]): void {
    this.subscribedMarkets = marketIds;
    this.clobWs.subscribe(marketIds);
    logger.info(`Subscribed to markets`, { count: marketIds.length });
  }

  stop(): void {
    logger.info('Stopping data ingestion layer');

    if (this.windowCheckInterval) {
      clearInterval(this.windowCheckInterval);
      this.windowCheckInterval = null;
    }

    this.clobWs.close();
    this.userWs.close();
    this.binanceWs.close();

    logger.info('Data ingestion layer stopped');
  }

  getMarketState(marketId: string): MarketState | undefined {
    return this.marketStates.get(marketId);
  }

  getLatestExternalPrice(): ExternalPriceData | null {
    return this.latestExternalPrice;
  }
}
