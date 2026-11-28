// lib/ratelimit.ts

interface Entry {
  count: number;
  resetAt: number;
}

export class SlidingWindowLimiter {
  private map = new Map<string, Entry>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Returns true if request is allowed, false if rate-limited */
  check(key: string): boolean {
    const now = Date.now();
    let entry = this.map.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.map.set(key, entry);
    }
    if (entry.count >= this.max) return false;
    entry.count++;
    return true;
  }

  /** Increment without blocking (for tracking failures) */
  increment(key: string): void {
    const now = Date.now();
    let entry = this.map.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.map.set(key, entry);
    }
    entry.count++;
  }

  /** Check without incrementing */
  isLimited(key: string): boolean {
    const now = Date.now();
    const entry = this.map.get(key);
    if (!entry || now >= entry.resetAt) return false;
    return entry.count >= this.max;
  }

  /** Clean up expired entries */
  prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.map) {
      if (now >= entry.resetAt) this.map.delete(key);
    }
  }
}

// Singletons on globalThis so they survive Next.js module reloads
declare global {
  // eslint-disable-next-line no-var
  var __ngbRateLimits: {
    loginGmail: SlidingWindowLimiter;
    loginIp: SlidingWindowLimiter;
    orgPin: SlidingWindowLimiter;
  } | undefined;
}

if (!globalThis.__ngbRateLimits) {
  globalThis.__ngbRateLimits = {
    loginGmail: new SlidingWindowLimiter(5, 10 * 60 * 1000),   // 5 failures per Gmail per 10 min
    loginIp: new SlidingWindowLimiter(120, 60 * 1000),          // 120 req/min per IP
    orgPin: new SlidingWindowLimiter(8, 10 * 60 * 1000),        // 8 failures per IP per 10 min
  };
}

export const rateLimits = globalThis.__ngbRateLimits;
