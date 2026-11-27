import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { NotificationPreferenceType } from '@prisma/client';
import * as argon2 from 'argon2';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { CacheService } from '@/cache/cache.service';
import { MailService } from '@/mail/mail.service';
import { PrismaService } from '@/prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { ChangePasswordDto, UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Optional() private readonly mailService?: MailService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  async logout(rawToken?: string) {
    if (rawToken && this.cacheService) {
      const decoded = this.jwtService.decode<{ exp?: number }>(rawToken);
      const ttlSeconds = decoded?.exp
        ? Math.max(1, decoded.exp - Math.floor(Date.now() / 1000))
        : 86400;
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      await this.cacheService.set(`auth:blacklist:${tokenHash}`, '1', ttlSeconds);
    }
    return {
      success: true,
      message: 'Đăng xuất thành công',
    };
  }

  async register(dto: RegisterDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException('Email này đã được sử dụng');
    }

    const hashedPassword = await argon2.hash(dto.password);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        username: dto.email.split('@')[0],
        name: dto.name,
        password: hashedPassword,
        phone: dto.phone,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    void this.mailService
      ?.sendWelcomeEmail({ to: user.email, name: user.name })
      .catch(() => undefined);

    return this.generateTokens(user);
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    const isMatch = await argon2.verify(user.password, dto.password);
    if (!isMatch) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
    }

    return this.generateTokens({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      avatar: user.avatar,
    });
  }

  async refreshToken(dto: RefreshTokenDto) {
    try {
      const refreshSecret =
        this.configService.get<string>('AUTH_REFRESH_SECRET') ||
        'secret_for_refresh';

      const payload = this.jwtService.verify(dto.refreshToken, {
        secret: refreshSecret,
      });

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          name: true,
          avatar: true,
          role: true,
          isActive: true,
        },
      });

      if (!user || !user.isActive) {
        throw new UnauthorizedException(
          'Tài khoản không hợp lệ hoặc đã bị vô hiệu hóa',
        );
      }

      return this.generateTokens({
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar,
        role: user.role,
      });
    } catch {
      throw new UnauthorizedException(
        'Refresh token không hợp lệ hoặc đã hết hạn',
      );
    }
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        password: true,
        isActive: true,
      },
    });

    if (user && user.isActive) {
      const expiresIn =
        this.configService.get<string>('AUTH_FORGOT_TOKEN_EXPIRES_IN') || '30m';
      const token = this.jwtService.sign(
        {
          sub: user.id,
          email: user.email,
          purpose: 'reset_password',
          fp: this.computePasswordFingerprint(user.password),
        },
        {
          secret: this.getForgotSecret(),
          expiresIn: expiresIn as any,
        },
      );

      const frontendUrl = (
        this.mailService?.getFrontendUrl() ||
        this.configService.get<string>('FRONTEND_URL') ||
        'http://localhost:3002'
      ).replace(/\/+$/, '');

      await this.mailService?.sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl: `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}`,
        expiresInLabel: '30 phút',
      });
    }

    return {
      success: true,
      message:
        'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    let payload: { sub?: string; purpose?: string; fp?: string };
    try {
      payload = this.jwtService.verify(dto.token, {
        secret: this.getForgotSecret(),
      });
    } catch {
      throw new BadRequestException(
        'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }

    if (payload.purpose !== 'reset_password' || !payload.sub) {
      throw new BadRequestException(
        'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, password: true, isActive: true },
    });

    if (
      !user ||
      !user.isActive ||
      this.computePasswordFingerprint(user.password) !== payload.fp
    ) {
      throw new BadRequestException(
        'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }

    const hashedPassword = await argon2.hash(dto.newPassword);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });

    void this.notificationsService
      ?.notifyUser({
        userId: user.id,
        title: 'Mật khẩu tài khoản vừa được đặt lại',
        message:
          'Mật khẩu của bạn vừa được thay đổi qua liên kết khôi phục. Nếu không phải bạn thực hiện, hãy liên hệ quản trị viên ngay.',
        type: 'security',
        preferenceType: NotificationPreferenceType.security,
        sendEmail: true,
        actionPath: '/dashboard/profile',
        actionLabel: 'Kiểm tra bảo mật',
        badge: 'Bảo mật',
      })
      .catch(() => undefined);

    return {
      success: true,
      message:
        'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.',
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.major !== undefined && { major: dto.major }),
        ...(dto.dateOfBirth !== undefined && {
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
        }),
        ...(dto.avatar !== undefined && { avatar: dto.avatar }),
      },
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
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Tài khoản không hợp lệ');
    }

    const isMatch = await argon2.verify(user.password, dto.currentPassword);
    if (!isMatch) {
      throw new BadRequestException('Mật khẩu hiện tại không chính xác');
    }

    const hashedPassword = await argon2.hash(dto.newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    return {
      success: true,
      message: 'Đổi mật khẩu thành công',
    };
  }

  private getForgotSecret(): string {
    return (
      this.configService.get<string>('AUTH_FORGOT_SECRET') ||
      this.configService.get<string>('AUTH_JWT_SECRET') ||
      'forgot_secret'
    );
  }

  private computePasswordFingerprint(passwordHash: string | null): string {
    return createHash('sha256')
      .update(passwordHash || '')
      .digest('hex')
      .slice(0, 16);
  }

  private generateTokens(user: {
    id: string;
    email: string;
    role: string;
    name?: string;
    avatar?: string | null;
  }) {
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const jwtSecret =
      this.configService.get<string>('AUTH_JWT_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'secret';
    const jwtExpiresIn =
      this.configService.get<string>('AUTH_JWT_TOKEN_EXPIRES_IN') || '1d';

    const refreshSecret =
      this.configService.get<string>('AUTH_REFRESH_SECRET') ||
      'secret_for_refresh';
    const refreshExpiresIn =
      this.configService.get<string>('AUTH_REFRESH_TOKEN_EXPIRES_IN') || '365d';

    const accessToken = this.jwtService.sign(payload, {
      secret: jwtSecret,
      expiresIn: jwtExpiresIn as any,
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: refreshSecret,
      expiresIn: refreshExpiresIn as any,
    });

    return {
      accessToken,
      refreshToken,
      user,
    };
  }
}
