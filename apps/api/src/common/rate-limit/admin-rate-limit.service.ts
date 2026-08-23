import { Injectable } from '@nestjs/common';

interface RateLimitBucket {
  count: number;
  expiresAt: number;
}

const MAX_BUCKETS = 10_000;

@Injectable()
export class AdminRateLimitService {
  private readonly buckets = new Map<string, RateLimitBucket>();

  isLoginBlocked(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    this.prune(now);
    const bucket = this.buckets.get(`login:${key}`);
    return Boolean(bucket && bucket.expiresAt > now && bucket.count >= limit);
  }

  recordLoginFailure(key: string, windowMs: number, now = Date.now()): void {
    this.prune(now);
    this.increment(`login:${key}`, windowMs, now);
  }

  clearLogin(key: string): void {
    this.buckets.delete(`login:${key}`);
  }

  consumeAdminRequest(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    this.prune(now);
    const bucketKey = `admin:${key}`;
    const bucket = this.buckets.get(bucketKey);
    if (bucket && bucket.expiresAt > now && bucket.count >= limit) {
      return false;
    }

    this.increment(bucketKey, windowMs, now);
    return true;
  }

  prune(now = Date.now()): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.expiresAt <= now) {
        this.buckets.delete(key);
      }
    }
  }

  private increment(key: string, windowMs: number, now: number): void {
    const existing = this.buckets.get(key);
    if (!existing || existing.expiresAt <= now) {
      if (this.buckets.size >= MAX_BUCKETS) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey) this.buckets.delete(oldestKey);
      }
      this.buckets.set(key, { count: 1, expiresAt: now + windowMs });
      return;
    }

    existing.count += 1;
  }
}
