/**
 * Retry utility with exponential backoff
 */

export interface RetryOptions {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
};

export async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {}
): Promise<T> {
  const opts: RetryOptions = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error | undefined;
  let delay = opts.initialDelayMs;

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt === opts.maxRetries) {
        throw lastError;
      }

      // Add jitter to prevent thundering herd
      const jitter = Math.random() * 100;
      await sleep(delay + jitter);

      delay = Math.min(delay * opts.backoffMultiplier, opts.maxDelayMs);
    }
  }

  throw lastError;
}

export class AbortError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AbortError';
  }
}

export async function retryUntil<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  options: {
    timeoutMs: number;
    intervalMs: number;
    name?: string;
  }
): Promise<T> {
  const startTime = Date.now();

  while (Date.now() - startTime < options.timeoutMs) {
    const value = await fn();
    if (predicate(value)) {
      return value;
    }
    await sleep(options.intervalMs);
  }

  throw new Error(`retryUntil timed out after ${options.timeoutMs}ms${options.name ? ` (${options.name})` : ''}`);
}
