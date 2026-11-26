import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const makeContext = (role?: UserRole): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { role } : undefined }),
      }),
    }) as unknown as ExecutionContext;

  it('allows request when no @Roles metadata is set', () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(makeContext())).toBe(true);
  });

  it('allows request when user role matches', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([UserRole.SUPERADMIN, UserRole.CNBM]),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(makeContext(UserRole.CNBM))).toBe(true);
  });

  it('throws ForbiddenException when role does not match or user is missing', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([UserRole.SUPERADMIN]),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(() => guard.canActivate(makeContext(UserRole.GV))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeContext())).toThrow(ForbiddenException);
  });
});
