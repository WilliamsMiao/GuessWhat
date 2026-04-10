import dotenv from 'dotenv';
import type { BotConfig, RiskLimits } from '../types/index.js';

dotenv.config();

function getEnv(key: string, defaultValue?: string): string {
  const value = process.env[key];
  if (value !== undefined && value !== '') {
    return value;
  }
  if (defaultValue !== undefined) {
    return defaultValue;
  }
  throw new Error(`Missing required environment variable: ${key}`);
}

function getEnvNumber(key: string, defaultValue?: number): number {
  const value = process.env[key];
  if (!value) return defaultValue ?? 0;
  const parsed = parseFloat(value);
  if (isNaN(parsed)) {
    throw new Error(`Invalid number for environment variable: ${key}`);
  }
  return parsed;
}

const riskDefaults: RiskLimits = {
  maxPositionSize: 100,
  maxTotalExposure: 1000,
  maxLossPerTrade: 50,
  timeStopSeconds: 15,
};

export const config: BotConfig = {
  polymarket: {
    apiKey: getEnv('POLYMARKET_API_KEY', ''),
    apiSecret: getEnv('POLYMARKET_API_SECRET', ''),
    passphrase: getEnv('POLYMARKET_PASSPHRASE', ''),
    clobWsUrl: 'wss://ws-subscriptions-clob.polymarket.com/ws/market',
    userWsUrl: 'wss://ws-subscriptions-clob.polymarket.com/ws/user',
  },
  binance: {
    wsUrl: getEnv('BINANCE_WS_URL', 'wss://stream.binance.com:9443/ws/btcusdt@trade'),
  },
  chainlink: {
    apiUrl: getEnv('CHAINLINK_API_URL', ''),
  },
  risk: {
    maxPositionSize: getEnvNumber('MAX_POSITION_SIZE', riskDefaults.maxPositionSize),
    maxTotalExposure: getEnvNumber('MAX_TOTAL_EXPOSURE', riskDefaults.maxTotalExposure),
    maxLossPerTrade: getEnvNumber('MAX_LOSS_PER_TRADE', riskDefaults.maxLossPerTrade),
    timeStopSeconds: getEnvNumber('TIME_STOP_SECONDS', riskDefaults.timeStopSeconds),
  },
  logging: {
    level: (getEnv('LOG_LEVEL', 'info') as BotConfig['logging']['level']),
  },
};

export function isConfigured(): boolean {
  return !!(
    config.polymarket.apiKey &&
    config.polymarket.apiSecret &&
    config.polymarket.passphrase
  );
}
