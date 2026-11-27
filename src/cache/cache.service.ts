import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly defaultTtlSeconds: number;
  private client: Redis | null = null;
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<(msg: string) => void>>();

  constructor(private readonly configService?: ConfigService) {
    const rawTtl = Number(
      this.configService?.get<string>('CACHE_DEFAULT_TTL_SECONDS') ||
        process.env.CACHE_DEFAULT_TTL_SECONDS ||
        120,
    );
    this.defaultTtlSeconds = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : 120;

    const redisUrl =
      this.configService?.get<string>('REDIS_URL') ||
      process.env.REDIS_URL ||
      '';
    const isTestEnv =
      process.env.NODE_ENV === 'test' ||
      process.env.VITEST === 'true' ||
      process.env.REDIS_ENABLED === 'false';

    if (redisUrl && !isTestEnv) {
      this.client = this.createClient(redisUrl);
    }
  }

  private createClient(redisUrl: string): Redis {
    const instance = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      connectTimeout: 5000,
      ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
    });

    instance.on('error', (err) => {
      this.logger.warn(`Valkey/Redis error: ${err.message}`);
    });

    return instance;
  }

  /** Used in unit tests to inject a mock Redis client cleanly. */
  setClientForTesting(client: Redis | null) {
    this.client = client;
  }

  async onModuleInit() {
    if (!this.client) return;
    try {
      await this.client.connect();
      this.logger.log('Connected to Valkey/Redis cache');
    } catch (error) {
      this.logger.warn(
        `Could not connect to Valkey/Redis (falling back to DB): ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  async onModuleDestroy() {
    const targets = [this.subscriber, this.client].filter(
      (c): c is Redis => Boolean(c),
    );
    this.subscriber = null;
    this.client = null;
    this.listeners.clear();

    await Promise.all(
      targets.map(async (conn) => {
        try {
          await conn.quit();
        } catch {
          conn.disconnect();
        }
      }),
    );
  }

  isAvailable(): boolean {
    return Boolean(this.client && this.client.status === 'ready');
  }

  async ping(): Promise<{ connected: boolean; latencyMs?: number }> {
    if (!this.client || this.client.status !== 'ready') {
      return { connected: false };
    }
    const startedAt = Date.now();
    try {
      await this.client.ping();
      return { connected: true, latencyMs: Date.now() - startedAt };
    } catch {
      return { connected: false };
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.isAvailable() || !this.client) return null;
    try {
      const raw = await this.client.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set(
    key: string,
    value: unknown,
    ttlSeconds = this.defaultTtlSeconds,
  ): Promise<void> {
    if (!this.isAvailable() || !this.client) return;
    try {
      const ttl = Math.max(1, Math.floor(ttlSeconds));
      await this.client.set(key, JSON.stringify(value), 'EX', ttl);
    } catch (error) {
      this.logger.warn(
        `Cache set failed for "${key}": ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.isAvailable() || !this.client || keys.length === 0) return;
    try {
      await this.client.del(...keys);
    } catch (error) {
      this.logger.warn(
        `Cache del failed: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  /** Deletes keys matching a prefix safely using cursor SCAN (never KEYS *). */
  async delByPrefix(prefix: string): Promise<number> {
    if (!this.isAvailable() || !this.client) return 0;
    let cursor = '0';
    let deletedCount = 0;

    try {
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          `${prefix}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          deletedCount += await this.client.del(...keys);
        }
      } while (cursor !== '0');
    } catch (error) {
      this.logger.warn(
        `Cache delByPrefix failed for "${prefix}": ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }

    return deletedCount;
  }

  async wrap<T>(
    key: string,
    ttlSeconds: number,
    factory: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }
    const fresh = await factory();
    if (fresh !== null && fresh !== undefined) {
      await this.set(key, fresh, ttlSeconds);
    }
    return fresh;
  }

  async publish(channel: string, payload: string): Promise<void> {
    if (!this.isAvailable() || !this.client) return;
    try {
      await this.client.publish(channel, payload);
    } catch (error) {
      this.logger.warn(
        `Pub/Sub publish failed on "${channel}": ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  async subscribe(
    channel: string,
    onMessage: (message: string) => void,
  ): Promise<void> {
    if (!this.client) return;

    try {
      if (!this.subscriber) {
        this.subscriber = this.client.duplicate();
        this.subscriber.on('error', (err) => {
          this.logger.warn(`Valkey/Redis subscriber error: ${err.message}`);
        });
        this.subscriber.on('message', (chan, message) => {
          const handlers = this.listeners.get(chan);
          if (!handlers) return;
          for (const handler of handlers) {
            handler(message);
          }
        });
        await this.subscriber.connect();
      }

      let channelListeners = this.listeners.get(channel);
      if (!channelListeners) {
        channelListeners = new Set();
        this.listeners.set(channel, channelListeners);
        await this.subscriber.subscribe(channel);
      }
      channelListeners.add(onMessage);
    } catch (error) {
      this.logger.warn(
        `Pub/Sub subscribe failed on "${channel}": ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }
}
