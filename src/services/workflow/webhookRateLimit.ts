/**
 * In-memory rate limiting for the optional Workflow webhook gateway.
 * Do not trust X-Forwarded-For on a localhost or tunnel listener.
 */
interface Bucket { since: number; count: number }

export class WebhookRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private overall: Bucket = { since: 0, count: 0 };

  private readonly perAddressLimit: number;
  private readonly globalLimit: number;
  private readonly windowMs: number;
  private readonly maxAddresses: number;

  constructor(perAddressLimit = 60, globalLimit = 300, windowMs = 60_000, maxAddresses = 2_048) {
    this.perAddressLimit = perAddressLimit;
    this.globalLimit = globalLimit;
    this.windowMs = windowMs;
    this.maxAddresses = maxAddresses;
  }

  allow(remoteAddress: string, now = Date.now()): boolean {
    const address = String(remoteAddress || 'unknown').slice(0, 100);
    if (!this.overall.since || now - this.overall.since >= this.windowMs) {
      this.overall = { since: now, count: 0 };
      this.buckets.clear();
    }

    let bucket = this.buckets.get(address);
    if (!bucket || now - bucket.since >= this.windowMs) {
      if (this.buckets.size >= this.maxAddresses) {
        // Bound memory; global rate limit still applies to new addresses.
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey) this.buckets.delete(oldestKey);
      }
      bucket = { since: now, count: 0 };
      this.buckets.set(address, bucket);
    }

    if (this.overall.count >= this.globalLimit || bucket.count >= this.perAddressLimit) return false;
    bucket.count += 1;
    this.overall.count += 1;
    return true;
  }
}
