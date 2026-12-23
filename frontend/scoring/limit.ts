/**
 * A small limit per visitor, counted in memory. Vercel's firewall rule is the real protection. This one covers the time
 * before the firewall counts, and each running copy of the function counts on its own.
 */
export class RateLimit {
  private readonly visitors = new Map<string, { since: number; count: number }>();

  constructor(
    private readonly requests: number,
    private readonly windowMs: number,
    private readonly maxVisitors = 5000,
  ) {}

  /** Seconds until the visitor may ask again, or 0 if this request is allowed. */
  check(visitor: string, now: number): number {
    const seen = this.visitors.get(visitor);
    if (!seen || now - seen.since >= this.windowMs) {
      if (this.visitors.size >= this.maxVisitors) this.forgetOld(now);
      this.visitors.delete(visitor); // so the map stays ordered by time
      this.visitors.set(visitor, { since: now, count: 1 });
      return 0;
    }
    seen.count += 1;
    return seen.count <= this.requests ? 0 : Math.ceil((seen.since + this.windowMs - now) / 1000);
  }

  private forgetOld(now: number) {
    for (const [visitor, { since }] of this.visitors) {
      if (now - since < this.windowMs && this.visitors.size < this.maxVisitors) return;
      this.visitors.delete(visitor);
    }
  }
}
