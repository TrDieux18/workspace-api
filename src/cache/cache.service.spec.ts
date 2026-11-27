import { describe, expect, it, vi } from 'vitest';
import { CacheService } from './cache.service';

describe('CacheService', () => {
  it('wraps cache miss/hit cleanly and handles prefix scan invalidation', async () => {
    const store = new Map<string, string>();
    const mockRedis = {
      status: 'ready',
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, val: string) => {
        store.set(key, val);
        return 'OK';
      }),
      del: vi.fn(async (...keys: string[]) => {
        let count = 0;
        for (const k of keys) {
          if (store.delete(k)) count += 1;
        }
        return count;
      }),
      scan: vi.fn(async () => ['0', ['semesters:active', 'semesters:list:1']]),
    };

    const service = new CacheService();
    service.setClientForTesting(mockRedis as never);

    const factory = vi.fn().mockResolvedValue({ id: 'sem-1', name: 'Fall 2026' });

    const first = await service.wrap('semesters:active', 120, factory);
    const second = await service.wrap('semesters:active', 120, factory);

    expect(first).toEqual({ id: 'sem-1', name: 'Fall 2026' });
    expect(second).toEqual({ id: 'sem-1', name: 'Fall 2026' });
    expect(factory).toHaveBeenCalledTimes(1);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);

    store.set('semesters:list:1', '{}');
    const deleted = await service.delByPrefix('semesters:');
    expect(deleted).toBe(2);
    expect(store.size).toBe(0);
  });

  it('degrades gracefully when Redis client is unavailable or fails', async () => {
    const service = new CacheService();
    const factory = vi.fn().mockResolvedValue(['cat-1']);

    const res = await service.wrap('activities:categories', 300, factory);
    expect(res).toEqual(['cat-1']);
    expect(factory).toHaveBeenCalledTimes(1);

    const failingRedis = {
      status: 'ready',
      get: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      set: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')),
    };
    service.setClientForTesting(failingRedis as never);

    const fallback = await service.wrap('activities:categories', 300, factory);
    expect(fallback).toEqual(['cat-1']);
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
