/**
 * Strategy tests
 */

import { StrategyA_MakerBot } from '../src/strategy/StrategyA_MakerBot.js';
import { StrategyB_SniperBot } from '../src/strategy/StrategyB_SniperBot.js';
import type { MarketState, ExternalPriceData, WindowContext, TechnicalIndicators } from '../src/types/index.js';

describe('Strategy A - Maker Bot', () => {
  let strategy: StrategyA_MakerBot;

  beforeEach(() => {
    strategy = new StrategyA_MakerBot();
  });

  const mockMarket: MarketState = {
    marketId: 'test-market',
    conditionId: 'test-condition',
    currentPrice: 0.52,
    orderBook: {
      bids: [{ price: 0.51, size: 100 }],
      asks: [{ price: 0.53, size: 100 }],
      marketId: 'test-market',
      timestamp: Date.now(),
    },
    windowEndTime: Date.now() + 15000,
    lastTradePrice: 0.52,
    lastUpdateTime: Date.now(),
  };

  const mockExternal: ExternalPriceData = {
    source: 'binance',
    price: 50000,
    timestamp: Date.now(),
    change24h: 2.5, // 2.5% change
  };

  describe('Time window detection', () => {
    it('should NOT trigger when time remaining is less than 10 seconds', () => {
      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 290000,
        endTime: Date.now() + 5000, // 5 seconds remaining
        timeRemaining: 5,
        isActive: true,
      };

      const signal = strategy.evaluate(mockMarket, mockExternal, window);
      expect(signal).toBeNull();
    });

    it('should NOT trigger when time remaining is more than 30 seconds', () => {
      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 270000,
        endTime: Date.now() + 60000, // 60 seconds remaining
        timeRemaining: 60,
        isActive: true,
      };

      const signal = strategy.evaluate(mockMarket, mockExternal, window);
      expect(signal).toBeNull();
    });

    it('should trigger when time remaining is between 10-30 seconds', () => {
      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 280000,
        endTime: Date.now() + 20000, // 20 seconds remaining
        timeRemaining: 20,
        isActive: true,
      };

      // Use high external confidence to exceed 80% threshold
      const highConfidenceExternal: ExternalPriceData = {
        ...mockExternal,
        change24h: 50, // 50% change = high confidence
      };

      const signal = strategy.evaluate(mockMarket, highConfidenceExternal, window);
      expect(signal).not.toBeNull();
      expect(signal!.strategy).toBe('A');
    });
  });

  describe('Confidence threshold', () => {
    it('should not trigger when confidence is below 80%', () => {
      strategy.setMinConfidence(0.9); // Set higher threshold

      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 280000,
        endTime: Date.now() + 20000,
        timeRemaining: 20,
        isActive: true,
      };

      const lowConfidenceExternal: ExternalPriceData = {
        ...mockExternal,
        change24h: 0.1, // Very small change = low confidence
      };

      const signal = strategy.evaluate(mockMarket, lowConfidenceExternal, window);
      expect(signal).toBeNull();
    });
  });

  describe('Signal generation', () => {
    it('should generate signal with correct structure', () => {
      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 280000,
        endTime: Date.now() + 20000,
        timeRemaining: 20,
        isActive: true,
      };

      // Use high external confidence to exceed 80% threshold
      const highConfidenceExternal: ExternalPriceData = {
        ...mockExternal,
        change24h: 50,
      };

      const signal = strategy.evaluate(mockMarket, highConfidenceExternal, window);

      expect(signal).not.toBeNull();
      expect(signal).toHaveProperty('strategy', 'A');
      expect(signal).toHaveProperty('action');
      expect(signal).toHaveProperty('side');
      expect(signal).toHaveProperty('price');
      expect(signal).toHaveProperty('size');
      expect(signal).toHaveProperty('confidence');
      expect(signal).toHaveProperty('reason');
      expect(signal).toHaveProperty('timestamp');
    });

    it('should set price between $0.90 and $0.95', () => {
      const window: WindowContext = {
        windowIndex: 1,
        startTime: Date.now() - 280000,
        endTime: Date.now() + 20000,
        timeRemaining: 20,
        isActive: true,
      };

      // Use high external confidence to exceed 80% threshold
      const highConfidenceExternal: ExternalPriceData = {
        ...mockExternal,
        change24h: 50,
      };

      const signal = strategy.evaluate(mockMarket, highConfidenceExternal, window);

      expect(signal!.price).toBeGreaterThanOrEqual(0.90);
      expect(signal!.price).toBeLessThanOrEqual(0.95);
    });
  });
});

describe('Strategy B - Sniper Bot (Reversal Strategy)', () => {
  let strategy: StrategyB_SniperBot;

  beforeEach(() => {
    strategy = new StrategyB_SniperBot();
  });

  describe('Price threshold', () => {
    it('should trigger on extremely low price (< 10 cents) with reversal signal', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.05, // Extremely low - odds 19:1
        orderBook: {
          bids: [{ price: 0.04, size: 10 }],
          asks: [{ price: 0.06, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.05,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 25, // Oversold
        momentum: 0.01, // Starting to rise (reversal signal)
        divergence: false,
      };

      const signal = strategy.evaluate(market, indicators);

      expect(signal).not.toBeNull();
      expect(signal!.strategy).toBe('B');
      expect(signal!.action).toBe('buy');
      expect(signal!.side).toBe('yes');
    });

    it('should NOT trigger on normal price range (no high odds)', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.50, // Normal price - no high odds
        orderBook: {
          bids: [{ price: 0.49, size: 100 }],
          asks: [{ price: 0.51, size: 100 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.50,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 25,
        momentum: 0.01,
        divergence: false,
      };

      // Even with oversold RSI, price is not low enough for high odds
      const signal = strategy.evaluate(market, indicators);
      expect(signal).toBeNull();
    });

    it('should NOT trigger on extremely high price (> 90 cents)', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.95, // Extremely high - odds are terrible
        orderBook: {
          bids: [{ price: 0.94, size: 10 }],
          asks: [{ price: 0.96, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.95,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 75, // Overbought
        momentum: -0.01,
        divergence: false,
      };

      // No signal - we only do low-price reversal bets
      const signal = strategy.evaluate(market, indicators);
      expect(signal).toBeNull();
    });
  });

  describe('Reversal signal detection', () => {
    it('should trigger on RSI oversold + rising momentum', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.08, // Low price - high odds
        orderBook: {
          bids: [{ price: 0.07, size: 10 }],
          asks: [{ price: 0.09, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.08,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 20, // Deeply oversold
        momentum: 0.02, // Starting to rise
        divergence: false,
      };

      const signal = strategy.evaluate(market, indicators);
      expect(signal).not.toBeNull();
    });

    it('should trigger on divergence signal alone', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.08, // Low price - high odds
        orderBook: {
          bids: [{ price: 0.07, size: 10 }],
          asks: [{ price: 0.09, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.08,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 50, // Neutral RSI - but divergence present
        momentum: 0,
        divergence: true, // Strong reversal signal
      };

      const signal = strategy.evaluate(market, indicators);
      expect(signal).not.toBeNull();
    });

    it('should NOT trigger without reversal signal even at low price', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.05, // Low price
        orderBook: {
          bids: [{ price: 0.04, size: 10 }],
          asks: [{ price: 0.06, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.05,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 50, // Neutral - no oversold
        momentum: 0, // No momentum
        divergence: false, // No divergence
      };

      // No reversal signal - no trade
      const signal = strategy.evaluate(market, indicators);
      expect(signal).toBeNull();
    });
  });

  describe('Expected value calculation', () => {
    it('should have positive expected value at low prices with reversal signal', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.05, // Very low = high odds
        orderBook: {
          bids: [{ price: 0.04, size: 10 }],
          asks: [{ price: 0.06, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.05,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 25, // Oversold
        momentum: 0.01, // Rising momentum
        divergence: false,
      };

      const signal = strategy.evaluate(market, indicators);

      expect(signal).not.toBeNull();
      // At price $0.05 with ~15% reversal prob:
      // EV = 0.15 * 0.95 - 0.85 * 0.05 = 0.1425 - 0.0425 = +$0.10
      expect(signal!.confidence).toBeGreaterThan(0.1);
    });
  });

  describe('Position sizing', () => {
    it('should use minimal position size for sniper', () => {
      const market: MarketState = {
        marketId: 'test-market',
        conditionId: 'test-condition',
        currentPrice: 0.05,
        orderBook: {
          bids: [{ price: 0.04, size: 10 }],
          asks: [{ price: 0.06, size: 10 }],
          marketId: 'test-market',
          timestamp: Date.now(),
        },
        windowEndTime: Date.now() + 60000,
        lastTradePrice: 0.05,
        lastUpdateTime: Date.now(),
      };

      const indicators: TechnicalIndicators = {
        rsi: 25,
        momentum: 0.01,
        divergence: false,
      };

      const signal = strategy.evaluate(market, indicators);

      // Sniper uses minimal size (config default is 10)
      expect(signal!.size).toBeLessThanOrEqual(10);
    });
  });
});
