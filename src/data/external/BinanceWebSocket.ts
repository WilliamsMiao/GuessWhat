/**
 * Binance WebSocket Client for BTC/USDT real-time price data
 * Public endpoint - no authentication required
 * Used as external price source to detect market trends
 */

import WebSocket from 'ws';
import { EventEmitter } from 'events';
import { createLogger } from '../../utils/logger.js';
import type { ExternalPriceData } from '../../types/index.js';

const logger = createLogger('BinanceWebSocket');

interface BinanceTradeMessage {
  e: 'trade';           // Event type
  E: number;            // Event time
  s: string;            // Symbol
  t: number;            // Trade ID
  p: string;            // Price
  q: string;            // Quantity
  b: number;            // Buyer order ID
  a: number;            // Seller order ID
  T: number;            // Trade time
  m: boolean;           // Is buyer maker
}

interface BinanceTickerMessage {
  e: '24hrTicker';
  E: number;
  s: string;
  p: string;            // Price change
  c: string;            // Last price
  h: string;            // High price
  l: string;            // Low price
  v: string;            // Total traded volume
}

export class BinanceWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private url: string;
  private symbol: string;
  private recentTrades: { price: number; timestamp: number }[] = [];
  private maxRecentTrades = 100;
  private lastPrice: number = 0;
  private priceChange24h: number = 0;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private isIntentionalClose = false;

  constructor(url: string, symbol: string = 'btcusdt') {
    super();
    this.url = url;
    this.symbol = symbol;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      logger.info(`Connecting to Binance WebSocket: ${this.url}`);

      this.ws = new WebSocket(this.url);

      this.ws.on('open', () => {
        logger.info('Binance WebSocket connected');

        // Subscribe to trade stream for the symbol
        const subscribeMsg = {
          method: 'SUBSCRIBE',
          params: [`${this.symbol}@trade`, `${this.symbol}@ticker`],
          id: 1,
        };
        this.ws!.send(JSON.stringify(subscribeMsg));

        this.reconnectAttempts = 0;
        resolve();
      });

      this.ws.on('message', (data: WebSocket.RawData) => {
        this.handleMessage(data);
      });

      this.ws.on('error', (error: Error) => {
        logger.error('Binance WebSocket error', { error: error.message });
        reject(error);
      });

      this.ws.on('close', (code: number, reason: Buffer) => {
        logger.warn(`Binance WebSocket closed`, { code, reason: reason.toString() });
        if (!this.isIntentionalClose) {
          this.attemptReconnect();
        }
      });
    });
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      logger.error('Max reconnection attempts reached for Binance WebSocket');
      this.emit('error', new Error('Max reconnection attempts reached'));
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
    logger.info(`Attempting to reconnect Binance WebSocket in ${delay}ms`);

    setTimeout(() => {
      this.connect().catch(() => {
        // Error already logged
      });
    }, delay);
  }

  private handleMessage(data: WebSocket.RawData): void {
    try {
      const message = JSON.parse(data.toString());

      // Skip subscription confirmations
      if (message.result !== undefined || message.id !== undefined) {
        return;
      }

      if (message.e === 'trade') {
        this.handleTrade(message as BinanceTradeMessage);
      } else if (message.e === '24hrTicker') {
        this.handleTicker(message as BinanceTickerMessage);
      }
    } catch (error) {
      logger.debug('Failed to parse Binance message', { error });
    }
  }

  private handleTrade(trade: BinanceTradeMessage): void {
    const price = parseFloat(trade.p);
    const timestamp = trade.T;

    // Update recent trades for momentum calculation
    this.recentTrades.push({ price, timestamp });
    if (this.recentTrades.length > this.maxRecentTrades) {
      this.recentTrades.shift();
    }

    this.lastPrice = price;

    const priceData: ExternalPriceData = {
      source: 'binance',
      price,
      timestamp,
      change24h: this.priceChange24h,
    };

    this.emit('trade', priceData);
  }

  private handleTicker(ticker: BinanceTickerMessage): void {
    this.lastPrice = parseFloat(ticker.c);
    this.priceChange24h = parseFloat(ticker.p);

    const priceData: ExternalPriceData = {
      source: 'binance',
      price: this.lastPrice,
      timestamp: ticker.E,
      change24h: this.priceChange24h,
    };

    this.emit('ticker', priceData);
  }

  /**
   * Calculate price momentum over the last N trades
   */
  getMomentum(period: number = 10): number {
    if (this.recentTrades.length < period) {
      return 0;
    }

    const trades = this.recentTrades.slice(-period);
    const firstPrice = trades[0].price;
    const lastPrice = trades[trades.length - 1].price;

    return (lastPrice - firstPrice) / firstPrice;
  }

  /**
   * Get recent price data for indicator calculation
   */
  getRecentPrices(): { price: number; timestamp: number }[] {
    return [...this.recentTrades];
  }

  getLastPrice(): number {
    return this.lastPrice;
  }

  get24hChange(): number {
    return this.priceChange24h;
  }

  close(): void {
    this.isIntentionalClose = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    logger.info('Binance WebSocket closed');
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
}
