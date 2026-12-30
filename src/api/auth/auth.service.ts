import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  NotificationPreferenceType,
  StageGroupStatus,
  UserRole,
  WorkspaceMemberStatus,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { NotificationsService } from '@/api/notifications/notifications.service';
import { CacheService } from '@/cache/cache.service';
import { MailService } from '@/mail/mail.service';
import { PrismaService } from '@/prisma/prisma.service';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { ChangePasswordDto, UpdateProfileDto } from './dto/update-profile.dto';

const REFRESH_BLACKLIST_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 ngày

interface GoogleTokenResponse {
  id_token?: string;
  access_token?: string;
  error?: string;
}

interface GoogleTokenInfoResponse {
  aud?: string;
  iss?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
}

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

  async logout(rawToken?: string, rawRefreshToken?: string) {
    if (rawToken) {
      await this.blacklistToken('auth:blacklist:', rawToken, 86400);
    }
    if (rawRefreshToken) {
      await this.blacklistToken(
        'auth:refresh-blacklist:',
        rawRefreshToken,
        REFRESH_BLACKLIST_TTL_SECONDS,
      );
    }
    return {
      success: true,
      message: 'Đăng xuất thành công',
    };
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException('Email này đã được sử dụng');
    }

    const hashedPassword = await argon2.hash(dto.password);

    const user = await this.createUserWithPersonalWorkspace({
      email,
      name: dto.name.trim(),
      password: hashedPassword,
      phone: dto.phone?.trim() || null,
      avatar: null,
    });

    void this.mailService
      ?.sendWelcomeEmail({ to: user.email, name: user.name })
      .catch(() => undefined);

    return {
      ...this.generateTokens(user),
      isNewUser: true,
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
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

  async googleLogin(dto: GoogleAuthDto) {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();
    const clientSecret = this.configService
      .get<string>('GOOGLE_CLIENT_SECRET')
      ?.trim();

    if (!clientId || !clientSecret) {
      throw new BadRequestException('Đăng nhập Google chưa được cấu hình');
    }

    const redirectUri = dto.redirectUri.trim();
    const allowedUris = this.getAllowedGoogleRedirectUris();
    if (!allowedUris.includes(redirectUri)) {
      throw new BadRequestException('Redirect URI không hợp lệ');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        code: dto.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    const tokenData = (await tokenRes
      .json()
      .catch(() => null)) as GoogleTokenResponse | null;

    if (!tokenRes.ok || !tokenData?.id_token) {
      throw new UnauthorizedException('Không thể xác thực mã đăng nhập Google');
    }

    // pt: Verify id_token via Google tokeninfo endpoint to avoid extra google-auth-library dependency.
    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenData.id_token)}`,
    );
    const info = (await infoRes
      .json()
      .catch(() => null)) as GoogleTokenInfoResponse | null;

    const isValidIssuer =
      info?.iss === 'https://accounts.google.com' ||
      info?.iss === 'accounts.google.com';
    const isVerifiedEmail =
      info?.email_verified === true || info?.email_verified === 'true';

    if (
      !infoRes.ok ||
      !info ||
      info.aud !== clientId ||
      !isValidIssuer ||
      !isVerifiedEmail ||
      typeof info.email !== 'string' ||
      info.email.trim().length === 0
    ) {
      throw new UnauthorizedException(
        'Tài khoản Google chưa xác minh email hoặc token không hợp lệ',
      );
    }

    const email = info.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatar: true,
        isActive: true,
      },
    });

    if (existing) {
      if (!existing.isActive) {
        throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
      }

      let avatar = existing.avatar;
      if (!avatar && info.picture) {
        await this.prisma.user.update({
          where: { id: existing.id },
          data: { avatar: info.picture },
        });
        avatar = info.picture;
      }

      return {
        ...this.generateTokens({
          id: existing.id,
          email: existing.email,
          role: existing.role,
          name: existing.name,
          avatar,
        }),
        isNewUser: false,
      };
    }

    const displayName = info.name?.trim() || email.split('@')[0];
    const created = await this.createUserWithPersonalWorkspace({
      email,
      name: displayName,
      password: null,
      avatar: info.picture || null,
    });

    void this.mailService
      ?.sendWelcomeEmail({ to: created.email, name: created.name })
      .catch(() => undefined);

    return {
      ...this.generateTokens(created),
      isNewUser: true,
    };
  }

  async refreshToken(dto: RefreshTokenDto) {
    try {
      const refreshSecret =
        this.configService.get<string>('AUTH_REFRESH_SECRET') ||
        'secret_for_refresh';

      const payload = this.jwtService.verify<{
        sub: string;
        type?: string;
        iat?: number;
      }>(dto.refreshToken, {
        secret: refreshSecret,
      });

      if (payload.type === 'access') {
        throw new UnauthorizedException('Token không hợp lệ để làm mới phiên');
      }

      if (this.cacheService) {
        const refreshHash = this.hashToken(dto.refreshToken);
        const revoked = await this.cacheService.get<string>(
          `auth:refresh-blacklist:${refreshHash}`,
        );
        if (revoked) {
          throw new UnauthorizedException(
            'Refresh token đã bị thu hồi, vui lòng đăng nhập lại',
          );
        }

        const revokedBefore = await this.cacheService.get<string>(
          `auth:revoked-before:${payload.sub}`,
        );
        if (revokedBefore && Number(revokedBefore) > (payload.iat ?? 0)) {
          throw new UnauthorizedException(
            'Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại',
          );
        }
      }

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

      // Rotate refresh token so replaying the previous token is rejected.
      await this.blacklistToken(
        'auth:refresh-blacklist:',
        dto.refreshToken,
        REFRESH_BLACKLIST_TTL_SECONDS,
      );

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

    await this.revokeAllUserSessions(user.id);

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
    const updated = await this.prisma.user.update({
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
    await this.cacheService?.del(`auth:user:${userId}`);
    return updated;
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user) {
      throw new UnauthorizedException('Tài khoản không hợp lệ');
    }

    if (!user.password) {
      throw new BadRequestException(
        'Tài khoản đăng nhập bằng Google chưa có mật khẩu. Vui lòng dùng Quên mật khẩu để tạo mật khẩu mới.',
      );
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

    await this.revokeAllUserSessions(userId);

    return {
      success: true,
      message: 'Đổi mật khẩu thành công',
    };
  }

  private async createUserWithPersonalWorkspace(params: {
    email: string;
    name: string;
    password: string | null;
    phone?: string | null;
    avatar?: string | null;
  }) {
    const baseUsername = (params.email.split('@')[0] || 'user').slice(0, 90);
    const existingUsername = await this.prisma.user.findUnique({
      where: { username: baseUsername },
      select: { id: true },
    });
    const username = existingUsername
      ? `${baseUsername}_${randomBytes(2).toString('hex')}`
      : baseUsername;
    const inviteCode = randomBytes(6).toString('hex');

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: params.email,
          username,
          name: params.name,
          password: params.password,
          phone: params.phone ?? null,
          avatar: params.avatar ?? null,
          role: UserRole.GV,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          avatar: true,
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          name: `${user.name}'s Workspace`,
          visibility: WorkspaceVisibility.private,
          inviteCode,
          ownerId: user.id,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          role: WorkspaceRole.owner,
          status: WorkspaceMemberStatus.active,
        },
      });

      const defaultStages = [
        {
          title: 'To Do',
          position: 0,
          color: '#64748B',
          stageGroup: StageGroupStatus.not_started,
          isBuiltIn: true,
          isCompleted: false,
        },
        {
          title: 'In Progress',
          position: 1,
          color: '#3B82F6',
          stageGroup: StageGroupStatus.active,
          isBuiltIn: true,
          isCompleted: false,
        },
        {
          title: 'Done',
          position: 2,
          color: '#10B981',
          stageGroup: StageGroupStatus.done,
          isBuiltIn: true,
          isCompleted: true,
        },
        {
          title: 'Closed',
          position: 3,
          color: '#94A3B8',
          stageGroup: StageGroupStatus.closed,
          isBuiltIn: true,
          isCompleted: true,
        },
      ];

      await tx.stage.createMany({
        data: defaultStages.map((s) => ({ ...s, workspaceId: workspace.id })),
      });

      await tx.workspaceViewSetting.create({
        data: {
          workspaceId: workspace.id,
          cardSize: 'medium',
          stackFields: false,
          showEmptyFields: false,
          maxVisibleAssignees: 3,
        },
      });

      return user;
    });
  }

  private getAllowedGoogleRedirectUris(): string[] {
    const raw = this.configService.get<string>('GOOGLE_ALLOWED_REDIRECT_URIS');
    if (raw?.trim()) {
      return raw
        .split(',')
        .map((uri) => uri.trim())
        .filter(Boolean);
    }
    const frontendUrl = (
      this.mailService?.getFrontendUrl() ||
      this.configService.get<string>('FRONTEND_URL') ||
      'http://localhost:3002'
    ).replace(/\/+$/, '');
    return [`${frontendUrl}/login`, `${frontendUrl}/signup`];
  }

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private async blacklistToken(
    prefix: string,
    rawToken: string,
    defaultTtlSeconds: number,
  ) {
    if (!this.cacheService) return;
    const decoded = this.jwtService.decode<{ exp?: number }>(rawToken);
    const ttlSeconds = decoded?.exp
      ? Math.max(1, decoded.exp - Math.floor(Date.now() / 1000))
      : defaultTtlSeconds;
    await this.cacheService.set(
      `${prefix}${this.hashToken(rawToken)}`,
      '1',
      ttlSeconds,
    );
  }

  private async revokeAllUserSessions(userId: string) {
    if (!this.cacheService) return;
    await this.cacheService.set(
      `auth:revoked-before:${userId}`,
      String(Math.floor(Date.now() / 1000)),
      REFRESH_BLACKLIST_TTL_SECONDS,
    );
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
    const basePayload = {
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

    const accessToken = this.jwtService.sign(
      { ...basePayload, type: 'access' },
      {
        secret: jwtSecret,
        expiresIn: jwtExpiresIn as any,
      },
    );

    const refreshToken = this.jwtService.sign(
      { ...basePayload, type: 'refresh' },
      {
        secret: refreshSecret,
        expiresIn: refreshExpiresIn as any,
      },
    );

    return {
      accessToken,
      refreshToken,
      user,
    };
  }
}
