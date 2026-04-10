// ============================================
// Global Type Definitions for Polymarket BTC Bot
// ============================================

// --- Market Data Types ---

export interface OrderBookLevel {
  price: number;
  size: number;
}

export interface OrderBook {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  marketId: string;
  timestamp: number;
}

export interface Trade {
  marketId: string;
  price: number;
  size: number;
  side: 'buy' | 'sell';
  timestamp: number;
  tradeId: string;
}

export interface MarketState {
  marketId: string;
  conditionId: string;
  currentPrice: number;      // 0-1 probability
  orderBook: OrderBook;
  windowEndTime: number;     // Unix timestamp in ms
  lastTradePrice: number;
  lastUpdateTime: number;
}

// --- Window Context ---

export interface WindowContext {
  windowIndex: number;
  startTime: number;
  endTime: number;
  timeRemaining: number;    // seconds until window end
  isActive: boolean;
}

// --- Strategy Signal Types ---

export type StrategyType = 'A' | 'B';
export type OrderAction = 'buy' | 'sell';
export type OrderSide = 'yes' | 'no';

export interface StrategySignal {
  strategy: StrategyType;
  action: OrderAction;
  side: OrderSide;
  price: number;             // 0-1 for yes/no, actual price for limit orders
  size: number;              // number of shares
  reason: string;
  confidence: number;        // 0-1 confidence level
  timestamp: number;
  marketId: string;
  conditionId: string;
}

// --- Execution Types ---

export interface ExecutionDecision {
  action: 'execute' | 'hold' | 'cancel';
  signal?: StrategySignal;
  orderId?: string;
}

export type OrderType = 'market' | 'limit' | 'maker';

export interface OrderRequest {
  marketId: string;
  conditionId: string;
  side: OrderSide;
  size: number;
  price: number;             // for limit/maker orders
  orderType: OrderType;
  feeRateBps: number;        // fee rate in basis points
}

export interface OrderResult {
  success: boolean;
  orderId?: string;
  filledSize?: number;
  avgFillPrice?: number;
  error?: string;
}

export interface Position {
  marketId: string;
  side: OrderSide;
  size: number;
  entryPrice: number;
  unrealizedPnl: number;
  windowEndTime: number;
}

// --- External Data Types ---

export interface ExternalPriceData {
  source: 'binance' | 'chainlink' | 'coinbase';
  price: number;
  timestamp: number;
  change24h: number;
}

export interface TechnicalIndicators {
  rsi: number;
  momentum: number;          // price change velocity
  divergence: boolean;       // price vs indicator divergence
}

// --- Risk Management Types ---

export interface RiskLimits {
  maxPositionSize: number;
  maxTotalExposure: number;
  maxLossPerTrade: number;
  timeStopSeconds: number;   // forced liquidation time before window end
}

export interface RiskStatus {
  canPlaceOrder: boolean;
  currentExposure: number;
  reason?: string;
}

// --- WebSocket Message Types ---

export interface CLOBMessage {
  type: 'orderbook' | 'trade' | 'price' | 'snapshot';
  marketId: string;
  data: unknown;
  timestamp: number;
}

export interface UserMessage {
  type: 'order' | 'fill' | 'balance' | 'position';
  data: unknown;
  timestamp: number;
}

// --- Settlement Types ---

export interface SettlementResult {
  marketId: string;
  windowIndex: number;
  winningSide: OrderSide;
  ourPosition: Position | null;
  settled: boolean;
  amount: number;
  error?: string;
}

// --- Config Types ---

export interface BotConfig {
  polymarket: {
    apiKey: string;
    apiSecret: string;
    passphrase: string;
    clobWsUrl: string;
    userWsUrl: string;
  };
  binance: {
    wsUrl: string;
  };
  chainlink: {
    apiUrl: string;
  };
  risk: RiskLimits;
  logging: {
    level: 'debug' | 'info' | 'warn' | 'error';
  };
}

// --- Event Types for Data Layer ---

export interface MarketUpdateEvent {
  type: 'market_update';
  market: MarketState;
  external: ExternalPriceData;
  indicators: TechnicalIndicators;
  window: WindowContext;
}

export interface OrderUpdateEvent {
  type: 'order_update';
  orderId: string;
  status: 'pending' | 'filled' | 'cancelled' | 'partial';
  filledSize?: number;
  avgFillPrice?: number;
}

export interface BalanceUpdateEvent {
  type: 'balance_update';
  available: number;
  total: number;
}
