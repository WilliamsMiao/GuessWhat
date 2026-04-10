/**
 * Polymarket CLOB WebSocket Client
 * Connects to: wss://ws-subscriptions-clob.polymarket.com/ws/market
 * Provides real-time orderbook, trades, and price data
 */

import WebSocket from 'ws';
import { EventEmitter } from 'events';
import { createLogger } from '../../utils/logger.js';
import type { OrderBook, Trade, CLOBMessage } from '../../types/index.js';

const logger = createLogger('CLOBWebSocket');

interface OrderBookUpdate {
  bids: [string, string][];  // [price, size][]
  asks: [string, string][];
}

interface TradeUpdate {
  id: string;
  price: string;
  size: string;
  side: 'buy' | 'sell';
  timestamp: string;
}

export class CLOBWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private url: string;
  private subscribedMarkets: Set<string> = new Set();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private isIntentionalClose = false;
  private orderBooks: Map<string, OrderBook> = new Map();

  constructor(url: string) {
    super();
    this.url = url;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      logger.info(`Connecting to CLOB WebSocket: ${this.url}`);

      this.ws = new WebSocket(this.url);

      this.ws.on('open', () => {
        logger.info('CLOB WebSocket connected');
        this.reconnectAttempts = 0;
        this.resubscribe();
        resolve();
      });

      this.ws.on('message', (data: WebSocket.RawData) => {
        this.handleMessage(data);
      });

      this.ws.on('error', (error: Error) => {
        logger.error('CLOB WebSocket error', { error: error.message });
        reject(error);
      });

      this.ws.on('close', (code: number, reason: Buffer) => {
        logger.warn(`CLOB WebSocket closed`, { code, reason: reason.toString() });
        if (!this.isIntentionalClose) {
          this.attemptReconnect();
        }
      });
    });
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      logger.error('Max reconnection attempts reached for CLOB WebSocket');
      this.emit('error', new Error('Max reconnection attempts reached'));
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
    logger.info(`Attempting to reconnect in ${delay}ms (attempt ${this.reconnectAttempts})`);

    setTimeout(() => {
      this.connect().catch(() => {
        // Error already logged in connect()
      });
    }, delay);
  }

  private resubscribe(): void {
    if (this.subscribedMarkets.size > 0) {
      const marketIds = Array.from(this.subscribedMarkets);
      this.subscribe(marketIds);
    }
  }

  subscribe(marketIds: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      logger.warn('Cannot subscribe - WebSocket not connected');
      return;
    }

    for (const marketId of marketIds) {
      this.subscribedMarkets.add(marketId);
    }

    const subscribeMsg = {
      type: 'subscribe',
      channel: 'markets',
      markets: marketIds,
    };

    this.ws.send(JSON.stringify(subscribeMsg));
    logger.info(`Subscribed to markets`, { markets: marketIds });
  }

  unsubscribe(marketIds: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    for (const marketId of marketIds) {
      this.subscribedMarkets.delete(marketId);
    }

    const unsubscribeMsg = {
      type: 'unsubscribe',
      channel: 'markets',
      markets: marketIds,
    };

    this.ws.send(JSON.stringify(unsubscribeMsg));
    logger.info(`Unsubscribed from markets`, { markets: marketIds });
  }

  private handleMessage(data: WebSocket.RawData): void {
    try {
      const message = JSON.parse(data.toString()) as CLOBMessage;

      switch (message.type) {
        case 'orderbook':
        case 'snapshot':
          this.handleOrderBookUpdate(message);
          break;
        case 'trade':
          this.handleTradeUpdate(message);
          break;
        case 'price':
          this.handlePriceUpdate(message);
          break;
        default:
          logger.debug('Unknown message type', { type: message.type });
      }
    } catch (error) {
      logger.error('Failed to parse CLOB message', { error });
    }
  }

  private handleOrderBookUpdate(message: CLOBMessage): void {
    const update = message.data as OrderBookUpdate;
    const existingBook = this.orderBooks.get(message.marketId);

    const newBook: OrderBook = {
      marketId: message.marketId,
      bids: (update.bids || []).map(([price, size]) => ({
        price: parseFloat(price),
        size: parseFloat(size),
      })),
      asks: (update.asks || []).map(([price, size]) => ({
        price: parseFloat(price),
        size: parseFloat(size),
      })),
      timestamp: message.timestamp,
    };

    // Merge with existing book for snapshot type
    if (message.type === 'snapshot' || !existingBook) {
      this.orderBooks.set(message.marketId, newBook);
    } else {
      // Incremental update - merge
      for (const [price, size] of update.bids) {
        const p = parseFloat(price);
        const s = parseFloat(size);
        if (s === 0) {
          newBook.bids = newBook.bids.filter(b => b.price !== p);
        }
      }
      for (const [price, size] of update.asks) {
        const p = parseFloat(price);
        const s = parseFloat(size);
        if (s === 0) {
          newBook.asks = newBook.asks.filter(a => a.price !== p);
        }
      }
      this.orderBooks.set(message.marketId, newBook);
    }

    this.emit('orderbook', newBook);
  }

  private handleTradeUpdate(message: CLOBMessage): void {
    const tradeData = message.data as TradeUpdate;
    const trade: Trade = {
      marketId: message.marketId,
      price: parseFloat(tradeData.price),
      size: parseFloat(tradeData.size),
      side: tradeData.side,
      timestamp: parseInt(tradeData.timestamp, 10),
      tradeId: tradeData.id,
    };

    this.emit('trade', trade);
  }

  private handlePriceUpdate(message: CLOBMessage): void {
    const price = parseFloat(message.data as string);
    this.emit('price', { marketId: message.marketId, price, timestamp: message.timestamp });
  }

  getOrderBook(marketId: string): OrderBook | undefined {
    return this.orderBooks.get(marketId);
  }

  close(): void {
    this.isIntentionalClose = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    logger.info('CLOB WebSocket closed');
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
}
