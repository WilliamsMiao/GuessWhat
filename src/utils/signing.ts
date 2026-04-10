/**
 * Order signing utilities for Polymarket
 * Critical: Must include feeRateBps in the signed message
 */

import { createHmac, randomBytes } from 'crypto';
import type { OrderRequest, OrderSide } from '../types/index.js';

export interface SignedOrder {
  marketId: string;
  conditionId: string;
  side: OrderSide;
  size: number;
  price: number;
  orderType: 'market' | 'limit' | 'maker';
  feeRateBps: number;
  salt: string;
  expiration: number;
  signature: string;
}

export interface UnsignedOrder extends Omit<SignedOrder, 'salt' | 'expiration' | 'signature'> {}

/**
 * Generate a random salt for order signing
 */
export function generateSalt(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Get order expiration time (default 60 seconds from now)
 */
export function getExpirationTime(msFromNow: number = 60000): number {
  return Date.now() + msFromNow;
}

/**
 * Sign an order using HMAC-SHA256
 * The message must include feeRateBps for correct fee calculation
 */
export function signOrder(
  unsignedOrder: UnsignedOrder,
  secret: string
): SignedOrder {
  const salt = generateSalt();
  const expiration = getExpirationTime();

  // Build the message to sign - feeRateBps is CRITICAL
  const message = {
    marketId: unsignedOrder.marketId,
    conditionId: unsignedOrder.conditionId,
    side: unsignedOrder.side,
    size: unsignedOrder.size,
    price: unsignedOrder.price,
    orderType: unsignedOrder.orderType,
    feeRateBps: unsignedOrder.feeRateBps,
    salt,
    expiration,
  };

  const messageStr = JSON.stringify(message, Object.keys(message).sort());
  const signature = createHmac('sha256', secret)
    .update(messageStr)
    .digest('hex');

  return {
    ...message,
    signature,
  };
}

/**
 * Verify order signature
 */
export function verifySignature(
  order: SignedOrder,
  secret: string
): boolean {
  const message = {
    marketId: order.marketId,
    conditionId: order.conditionId,
    side: order.side,
    size: order.size,
    price: order.price,
    orderType: order.orderType,
    feeRateBps: order.feeRateBps,
    salt: order.salt,
    expiration: order.expiration,
  };

  const messageStr = JSON.stringify(message, Object.keys(message).sort());
  const expectedSignature = createHmac('sha256', secret)
    .update(messageStr)
    .digest('hex');

  return order.signature === expectedSignature;
}

/**
 * Check if an order has expired
 */
export function isOrderExpired(order: SignedOrder): boolean {
  return Date.now() > order.expiration;
}
