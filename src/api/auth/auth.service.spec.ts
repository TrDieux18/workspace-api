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

  it('blacklists both access and refresh tokens on logout and rejects refresh replay', async () => {
    const store = new Map<string, string>();
    const cacheService = {
      set: vi.fn().mockImplementation((k: string, v: string) => {
        store.set(k, v);
        return Promise.resolve();
      }),
      get: vi.fn().mockImplementation((k: string) => Promise.resolve(store.get(k) ?? null)),
    };

    const configService = new ConfigService({
      AUTH_JWT_SECRET: 'jwt_test_secret',
      AUTH_REFRESH_SECRET: 'refresh_test_secret',
      AUTH_JWT_TOKEN_EXPIRES_IN: '1h',
      AUTH_REFRESH_TOKEN_EXPIRES_IN: '7d',
      FRONTEND_URL: 'http://localhost:3002',
    });
    const jwtService = new JwtService();
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u-1',
          email: 'gv@ptit.edu.vn',
          name: 'Giang Vien',
          avatar: null,
          role: 'GV',
          isActive: true,
        }),
      },
    };

    const service = new AuthService(
      prisma as never,
      jwtService,
      configService,
      undefined,
      undefined,
      cacheService as never,
    );

    const access = jwtService.sign(
      { sub: 'u-1', email: 'gv@ptit.edu.vn', role: 'GV', type: 'access' },
      { secret: 'jwt_test_secret', expiresIn: '1h' },
    );
    const refresh = jwtService.sign(
      { sub: 'u-1', email: 'gv@ptit.edu.vn', role: 'GV', type: 'refresh' },
      { secret: 'refresh_test_secret', expiresIn: '7d' },
    );

    const rotated = await service.refreshToken({ refreshToken: refresh });
    expect(rotated.accessToken).toBeTruthy();

    // Replaying the consumed refresh token must fail
    await expect(
      service.refreshToken({ refreshToken: refresh }),
    ).rejects.toThrow();

    // Logout blacklists the new refresh token too
    await service.logout(access, rotated.refreshToken);
    await expect(
      service.refreshToken({ refreshToken: rotated.refreshToken }),
    ).rejects.toThrow();
  });

  it('normalizes email, creates personal workspace on Google signup, and handles existing user', async () => {
    const configService = new ConfigService({
      AUTH_JWT_SECRET: 'jwt_test_secret',
      AUTH_REFRESH_SECRET: 'refresh_test_secret',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_ALLOWED_REDIRECT_URIS: 'http://localhost:3002/login,http://localhost:3002/signup',
    });
    const jwtService = new JwtService();
    const mailService = {
      getFrontendUrl: () => 'http://localhost:3002',
      sendWelcomeEmail: vi.fn().mockResolvedValue({ sent: true }),
    };

    const txMock = {
      user: {
        create: vi.fn().mockResolvedValue({
          id: 'u-google-1',
          email: 'lecturer@ptit.edu.vn',
          name: 'Nguyen Van A',
          role: 'GV',
          avatar: 'https://lh3.googleusercontent.com/avatar.png',
        }),
      },
      workspace: {
        create: vi.fn().mockResolvedValue({ id: 'ws-1' }),
      },
      workspaceMember: { create: vi.fn().mockResolvedValue({}) },
      stage: { createMany: vi.fn().mockResolvedValue({}) },
      workspaceViewSetting: { create: vi.fn().mockResolvedValue({}) },
    };

    const prisma = {
      user: {
        findUnique: vi
          .fn()
          // 1st call: googleLogin finds no existing user by email
          .mockResolvedValueOnce(null)
          // 2nd call: createUserWithPersonalWorkspace checks username uniqueness
          .mockResolvedValueOnce(null)
          // 3rd call: existing user login
          .mockResolvedValueOnce({
            id: 'u-google-1',
            email: 'lecturer@ptit.edu.vn',
            name: 'Nguyen Van A',
            role: 'GV',
            avatar: null,
            isActive: true,
          }),
        update: vi.fn().mockResolvedValue({ id: 'u-google-1' }),
      },
      $transaction: vi.fn().mockImplementation((cb) => cb(txMock)),
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url.includes('oauth2.googleapis.com/tokeninfo')) {
        return new Response(
          JSON.stringify({
            aud: 'test-client-id',
            iss: 'https://accounts.google.com',
            email: 'Lecturer@PTIT.edu.vn',
            email_verified: true,
            name: 'Nguyen Van A',
            picture: 'https://lh3.googleusercontent.com/avatar.png',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ id_token: 'mock-id-token' }), {
        status: 200,
      });
    });

    try {
      const service = new AuthService(
        prisma as never,
        jwtService,
        configService,
        mailService as never,
      );

      await expect(
        service.googleLogin({
          code: 'auth-code',
          redirectUri: 'https://evil.example.com/callback',
        }),
      ).rejects.toThrow(BadRequestException);

      const firstSignup = await service.googleLogin({
        code: 'auth-code',
        redirectUri: 'http://localhost:3002/signup',
      });
      expect(firstSignup.isNewUser).toBe(true);
      expect(firstSignup.user.email).toBe('lecturer@ptit.edu.vn');
      expect(txMock.workspace.create).toHaveBeenCalledTimes(1);

      const secondLogin = await service.googleLogin({
        code: 'auth-code-2',
        redirectUri: 'http://localhost:3002/login',
      });
      expect(secondLogin.isNewUser).toBe(false);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u-google-1' },
        data: { avatar: 'https://lh3.googleusercontent.com/avatar.png' },
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('revokes prior sessions on changePassword and rejects Google-only accounts cleanly', async () => {
    const cacheService = {
      set: vi.fn().mockResolvedValue(undefined),
    };
    const configService = new ConfigService({
      AUTH_JWT_SECRET: 'jwt_test_secret',
    });
    const jwtService = new JwtService();
    const oldHash = await argon2.hash('OldPass123');

    const prisma = {
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: 'u-google', password: null })
          .mockResolvedValueOnce({ id: 'u-pass', password: oldHash }),
        update: vi.fn().mockResolvedValue({ id: 'u-pass' }),
      },
    };

    const service = new AuthService(
      prisma as never,
      jwtService,
      configService,
      undefined,
      undefined,
      cacheService as never,
    );

    await expect(
      service.changePassword('u-google', {
        currentPassword: 'any',
        newPassword: 'NewPassword123',
      }),
    ).rejects.toThrow(BadRequestException);

    const changed = await service.changePassword('u-pass', {
      currentPassword: 'OldPass123',
      newPassword: 'NewPassword123',
    });
    expect(changed.success).toBe(true);
    expect(cacheService.set).toHaveBeenCalledWith(
      'auth:revoked-before:u-pass',
      expect.any(String),
      expect.any(Number),
    );
  });
});
