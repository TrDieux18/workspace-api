import { createHash } from 'node:crypto';
import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { CacheService } from '@/cache/cache.service';
import { PrismaService } from '@/prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  type?: 'access' | 'refresh';
  iat?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly prisma: PrismaService,
    configService: ConfigService,
    @Optional() private readonly cacheService?: CacheService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey:
        configService.get<string>('AUTH_JWT_SECRET') ||
        configService.get<string>('JWT_SECRET') ||
        'secret',
    });
  }

  async validate(
    req: { headers?: { authorization?: string } },
    payload: JwtPayload,
  ) {
    if (payload.type === 'refresh') {
      throw new UnauthorizedException('Token không hợp lệ cho truy cập API');
    }

    const authHeader = req?.headers?.authorization;
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;

    const userCacheKey = `auth:user:${payload.sub}`;
    let cachedUser: Record<string, unknown> | null = null;

    if (this.cacheService) {
      const blacklistKey = rawToken
        ? `auth:blacklist:${createHash('sha256').update(rawToken).digest('hex')}`
        : null;
      const revokedBeforeKey = `auth:revoked-before:${payload.sub}`;

      let revoked: string | null = null;
      let revokedBefore: string | null = null;

      if (typeof this.cacheService.mget === 'function') {
        const keys = blacklistKey
          ? [blacklistKey, revokedBeforeKey, userCacheKey]
          : [revokedBeforeKey, userCacheKey];
        const results = await this.cacheService.mget<unknown>(keys);
        if (blacklistKey) {
          revoked = results[0] as string | null;
          revokedBefore = results[1] as string | null;
          cachedUser = results[2] as Record<string, unknown> | null;
        } else {
          revokedBefore = results[0] as string | null;
          cachedUser = results[1] as Record<string, unknown> | null;
        }
      } else {
        // Fallback for unit-test mocks that only stub cacheService.get()
        const [r, rb, u] = await Promise.all([
          blacklistKey ? this.cacheService.get<string>(blacklistKey) : null,
          this.cacheService.get<string>(revokedBeforeKey),
          this.cacheService.get<Record<string, unknown>>(userCacheKey),
        ]);
        revoked = r;
        revokedBefore = rb;
        cachedUser = u;
      }

      if (revoked) {
        throw new UnauthorizedException('Phiên đăng nhập đã đăng xuất');
      }

      if (revokedBefore && payload.iat && payload.iat < Number(revokedBefore)) {
        throw new UnauthorizedException(
          'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại',
        );
      }

      if (cachedUser && cachedUser.isActive === true) {
        return cachedUser;
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        phone: true,
        major: true,
        dateOfBirth: true,
        role: true,
        avatar: true,
        isActive: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Tài khoản không hợp lệ hoặc đã bị vô hiệu hóa');
    }

    // pt: 60s user profile cache cuts 1 DB round-trip per API request; revocation still checked live in Redis
    void this.cacheService?.set?.(userCacheKey, user, 60);

    return user;
  }
}
