/**
 * Polymarket User WebSocket Client
 * Connects to: wss://ws-subscriptions-clob.polymarket.com/ws/user
 * Requires authentication - provides order status, fills, balance updates
 */

import WebSocket from 'ws';
import { EventEmitter } from 'events';
import { createLogger } from '../../utils/logger.js';
import type { OrderResult, Position } from '../../types/index.js';

const logger = createLogger('UserWebSocket');

interface UserOrderUpdate {
  orderId: string;
  status: 'pending' | 'open' | 'filled' | 'cancelled' | 'partial';
  filledSize?: number;
  avgFillPrice?: number;
  size: number;
  price: number;
}

interface UserBalanceUpdate {
  available: string;
  total: string;
  currency: string;
}

interface UserPositionUpdate {
  positions: Position[];
}

export class UserWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private url: string;
  private apiKey: string;
  private apiSecret: string;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private isIntentionalClose = false;
  private authToken: string | null = null;

  constructor(url: string, apiKey: string, apiSecret: string) {
    super();
    this.url = url;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      logger.info(`Connecting to User WebSocket: ${this.url}`);

      this.ws = new WebSocket(this.url);

      this.ws.on('open', async () => {
        logger.info('User WebSocket connected, authenticating...');
        try {
          await this.authenticate();
          this.reconnectAttempts = 0;
          resolve();
        } catch (error) {
          reject(error);
        }
      });

      this.ws.on('message', (data: WebSocket.RawData) => {
        this.handleMessage(data);
      });

      this.ws.on('error', (error: Error) => {
        logger.error('User WebSocket error', { error: error.message });
        reject(error);
      });

      this.ws.on('close', (code: number, reason: Buffer) => {
        logger.warn(`User WebSocket closed`, { code, reason: reason.toString() });
        if (!this.isIntentionalClose) {
          this.attemptReconnect();
        }
      });
    });
  }

  private async authenticate(): Promise<void> {
    // In production, generate proper authentication token using HMAC
    // This is a placeholder for the authentication flow
    const authMessage = {
      type: 'auth',
      apiKey: this.apiKey,
      timestamp: Date.now(),
      signature: this.generateAuthSignature(),
    };

    return new Promise((resolve, reject) => {
      if (!this.ws) {
        reject(new Error('WebSocket not initialized'));
        return;
      }

      const timeout = setTimeout(() => {
        reject(new Error('Authentication timeout'));
      }, 10000);

      this.ws.once('message', (data: WebSocket.RawData) => {
        clearTimeout(timeout);
        const response = JSON.parse(data.toString());
        if (response.type === 'auth_success') {
          this.authToken = response.token;
          logger.info('User WebSocket authenticated successfully');
          resolve();
        } else {
          reject(new Error(`Authentication failed: ${response.error}`));
        }
      });

      this.ws.send(JSON.stringify(authMessage));
    });
  }

  private generateAuthSignature(): string {
    // In production, use HMAC with apiSecret to sign timestamp
    // Placeholder implementation
    const message = `${this.apiKey}:${Date.now()}`;
    return Buffer.from(message).toString('base64');
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      logger.error('Max reconnection attempts reached for User WebSocket');
      this.emit('error', new Error('Max reconnection attempts reached'));
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
    logger.info(`Attempting to reconnect User WebSocket in ${delay}ms`);

    setTimeout(() => {
      this.connect().catch(() => {
        // Error already logged
      });
    }, delay);
  }

  private handleMessage(data: WebSocket.RawData): void {
    try {
      const message = JSON.parse(data.toString());

      switch (message.type) {
        case 'order_update':
          this.handleOrderUpdate(message as UserOrderUpdate);
          break;
        case 'balance_update':
          this.handleBalanceUpdate(message as UserBalanceUpdate);
          break;
        case 'position_update':
          this.handlePositionUpdate(message as UserPositionUpdate);
          break;
        default:
          logger.debug('Unknown user message type', { type: message.type });
      }
    } catch (error) {
      logger.error('Failed to parse user WebSocket message', { error });
    }
  }

  private handleOrderUpdate(update: UserOrderUpdate): void {
    const result: OrderResult = {
      success: update.status === 'filled',
      orderId: update.orderId,
      filledSize: update.filledSize,
      avgFillPrice: update.avgFillPrice,
    };

    if (update.status === 'cancelled') {
      result.error = 'Order was cancelled';
    }

    this.emit('orderUpdate', result);
    logger.info(`Order update received`, { orderId: update.orderId, status: update.status });
  }

  private handleBalanceUpdate(update: UserBalanceUpdate): void {
    this.emit('balanceUpdate', {
      available: parseFloat(update.available),
      total: parseFloat(update.total),
      currency: update.currency,
    });
    logger.debug(`Balance update`, { available: update.available, total: update.total });
  }

  private handlePositionUpdate(update: UserPositionUpdate): void {
    this.emit('positionUpdate', update.positions);
    logger.debug(`Position update`, { count: update.positions.length });
  }

  close(): void {
    this.isIntentionalClose = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.authToken = null;
    logger.info('User WebSocket closed');
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.authToken !== null;
  }
}
