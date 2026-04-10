# Polymarket BTC Trading Bot

Lightweight automated trading system for Polymarket BTC markets, featuring a dual-strategy parallel architecture with single-brain decision making.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     Data Ingestion Layer                        │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Polymarket  │  │  Binance    │  │      User WebSocket      │ │
│  │  CLOB WS    │  │   Price     │  │   (Orders/Fills/Balance)  │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Strategy Engine Layer                         │
│              "Single Brain" Decision Center                      │
│  ┌──────────────────────┐    ┌──────────────────────┐         │
│  │   Strategy A        │    │   Strategy B         │         │
│  │   Maker Bot          │    │   Sniper Bot         │         │
│  │   (High confidence   │    │   (Contrarian        │         │
│  │    end-of-window     │    │    high-odds)         │         │
│  │    market making)    │    │                      │         │
│  └──────────────────────┘    └──────────────────────┘         │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                 Execution & Risk Layer                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │   Order     │  │   Risk      │  │      Auto Settlement     │ │
│  │   Manager   │  │   Manager   │  │  (Post-window redemption)│ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## Strategies

### Strategy A: Maker Bot (High-Confidence End-of-Window)

- **Trigger**: Last 10-30 seconds of each 5-minute window
- **Condition**: External price certainty > 80%
- **Action**: Place maker limit orders at $0.90-$0.95
- **Goal**: Earn spread + maker rebates on high-probability outcomes

### Strategy B: Sniper Bot (Contrarian High-Odds)

- **Trigger**: RSI oversold/overbought + extreme Polymarket pricing (<$0.10 or >$0.90)
- **Condition**: Market panic or euphoria creating mispricing
- **Action**: Small position in the opposite direction
- **Goal**: Capture mean-reversion with favorable risk/reward

## Setup

```bash
# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Configure API credentials
# Edit .env with your Polymarket API key and secret
```

## Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `POLYMARKET_API_KEY` | Polymarket API key | (required) |
| `POLYMARKET_API_SECRET` | Polymarket API secret | (required) |
| `MAX_POSITION_SIZE` | Max size per position | 100 |
| `MAX_TOTAL_EXPOSURE` | Max total exposure | 1000 |
| `MIN_CONFIDENCE_A` | Min confidence for Strategy A | 0.80 |

## Usage

```bash
# Build
npm run build

# Run tests
npm test

# Start bot (with market subscription)
npm start market-id-1 market-id-2

# Development mode
npm run dev
```

## Key Features

- **WebSocket-first**: Real-time data via Polymarket CLOB and Binance price streams
- **Dynamic fee calculation**: Orders signed with correct `feeRateBps`
- **Automatic settlement**: Shares auto-redeemed after each 5-min window
- **Risk management**: Position limits, time stops, loss limits
- **Exponential backoff**: Resilient to network issues

## Project Structure

```
src/
├── index.ts              # Entry point
├── config/               # Configuration
├── data/                 # Data ingestion layer
│   ├── DataIngestionLayer.ts
│   ├── polymarket/       # Polymarket WebSocket clients
│   └── external/        # External data sources (Binance)
├── strategy/            # Strategy engine
│   ├── StrategyEngine.ts
│   ├── StrategyA_MakerBot.ts
│   └── StrategyB_SniperBot.ts
├── execution/           # Order execution & risk
│   ├── ExecutionLayer.ts
│   ├── OrderManager.ts
│   └── RiskManager.ts
├── settlement/          # Auto settlement
│   └── AutoSettlement.ts
├── types/               # TypeScript definitions
└── utils/               # Utilities
    ├── logger.ts
    ├── signing.ts
    └── retry.ts
```

## Testing

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage
```

## Deployment Notes

- Deploy on cloud server near Polymarket infrastructure (AWS us-east-1)
- Use paper trading mode initially for 1-2 weeks
- Monitor WebSocket connection stability
- Review signal stats regularly

## Risk Disclaimers

- This software is for educational purposes
- Past performance does not guarantee future results
- Always use proper risk management
- Test thoroughly before live trading
