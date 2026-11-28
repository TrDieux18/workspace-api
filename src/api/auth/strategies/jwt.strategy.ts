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

    if (this.cacheService) {
      if (rawToken) {
        const tokenHash = createHash('sha256').update(rawToken).digest('hex');
        const revoked = await this.cacheService.get<string>(
          `auth:blacklist:${tokenHash}`,
        );
        if (revoked) {
          throw new UnauthorizedException('Phiên đăng nhập đã đăng xuất');
        }
      }

      const revokedBefore = await this.cacheService.get<string>(
        `auth:revoked-before:${payload.sub}`,
      );
      if (revokedBefore && payload.iat && payload.iat < Number(revokedBefore)) {
        throw new UnauthorizedException(
          'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại',
        );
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

    return user;
  }
}
