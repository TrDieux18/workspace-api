import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { NotificationPreferenceType } from '@prisma/client';
import * as argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService password reset flow', () => {
  const createDeps = () => {
    const configService = new ConfigService({
      AUTH_JWT_SECRET: 'jwt_test_secret',
      AUTH_FORGOT_SECRET: 'forgot_test_secret',
      AUTH_FORGOT_TOKEN_EXPIRES_IN: '30m',
      FRONTEND_URL: 'http://localhost:3002',
    });
    const jwtService = new JwtService();
    const mailService = {
      getFrontendUrl: () => 'http://localhost:3002',
      sendPasswordResetEmail: vi.fn().mockResolvedValue({ sent: true }),
      sendWelcomeEmail: vi.fn().mockResolvedValue({ sent: true }),
    };
    const notificationsService = {
      notifyUser: vi.fn().mockResolvedValue({ skipped: false, emailSent: true }),
    };
    return { configService, jwtService, mailService, notificationsService };
  };

  it('returns generic success without sending email when email is unknown', async () => {
    const { configService, jwtService, mailService, notificationsService } =
      createDeps();
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    };

    const service = new AuthService(
      prisma as never,
      jwtService,
      configService,
      mailService as never,
      notificationsService as never,
    );

    const res = await service.forgotPassword({ email: 'missing@ptit.edu.vn' });
    expect(res.success).toBe(true);
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('issues one-time reset token, resets password with argon2, and rejects reuse', async () => {
    const { configService, jwtService, mailService, notificationsService } =
      createDeps();
    const initialHash = await argon2.hash('OldPass123');
    let currentHash = initialHash;

    const prisma = {
      user: {
        findUnique: vi.fn().mockImplementation(() =>
          Promise.resolve({
            id: 'user-1',
            email: 'teacher@ptit.edu.vn',
            name: 'Teacher',
            password: currentHash,
            isActive: true,
          }),
        ),
        update: vi
          .fn()
          .mockImplementation(({ data }: { data: { password: string } }) => {
            currentHash = data.password;
            return Promise.resolve({ id: 'user-1' });
          }),
      },
    };

    const service = new AuthService(
      prisma as never,
      jwtService,
      configService,
      mailService as never,
      notificationsService as never,
    );

    await service.forgotPassword({ email: 'Teacher@ptit.edu.vn' });
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

    const callArg = mailService.sendPasswordResetEmail.mock.calls[0][0] as {
      resetUrl: string;
    };
    const token = decodeURIComponent(callArg.resetUrl.split('token=')[1]);

    const resetRes = await service.resetPassword({
      token,
      newPassword: 'NewStrongPassword1',
    });
    expect(resetRes.success).toBe(true);
    expect(await argon2.verify(currentHash, 'NewStrongPassword1')).toBe(true);
    expect(notificationsService.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: 'security',
        preferenceType: NotificationPreferenceType.security,
      }),
    );

    await expect(
      service.resetPassword({ token, newPassword: 'AnotherPassword2' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blacklists active JWT token in CacheService on logout', async () => {
    const { configService, jwtService, mailService, notificationsService } =
      createDeps();
    const cacheService = {
      set: vi.fn().mockResolvedValue(undefined),
    };

    const service = new AuthService(
      {} as never,
      jwtService,
      configService,
      mailService as never,
      notificationsService as never,
      cacheService as never,
    );

    const token = jwtService.sign(
      { sub: 'u-1', email: 'gv@ptit.edu.vn', role: 'GV' },
      { secret: 'jwt_test_secret', expiresIn: '1h' },
    );

    const res = await service.logout(token);
    expect(res.success).toBe(true);
    expect(cacheService.set).toHaveBeenCalledWith(
      expect.stringMatching(/^auth:blacklist:[a-f0-9]{64}$/),
      '1',
      expect.any(Number),
    );
  });
});
