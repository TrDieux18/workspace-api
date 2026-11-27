import { ConflictException } from '@nestjs/common';
import { TenantStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TenantsService } from './tenants.service';

describe('TenantsService', () => {
  const createDeps = () => {
    const prisma = {
      tenant: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: 't-1',
          code: 'PTIT_HN',
          name: 'PTIT HN',
          schemaName: 'tenant_ptit_hn',
          status: TenantStatus.active,
        }),
        update: vi.fn().mockResolvedValue({
          id: 't-1',
          status: TenantStatus.inactive,
        }),
      },
    };
    return {
      prisma,
      service: new TenantsService(prisma as never),
    };
  };

  it('creates tenant with uppercase code and generated schemaName', async () => {
    const { service, prisma } = createDeps();

    const created = await service.create({
      code: 'ptit_hn',
      name: 'PTIT HN',
      address: 'Hà Nội',
    });

    expect(created.code).toBe('PTIT_HN');
    expect(prisma.tenant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'PTIT_HN',
          schemaName: 'tenant_ptit_hn',
        }),
      }),
    );
  });

  it('throws ConflictException on duplicate code and supports toggleStatus & soft remove', async () => {
    const { service, prisma } = createDeps();
    prisma.tenant.findFirst.mockResolvedValueOnce({ id: 't-existing' });

    await expect(
      service.create({ code: 'PTIT_HN', name: 'Duplicate' }),
    ).rejects.toThrow(ConflictException);

    prisma.tenant.findFirst.mockResolvedValueOnce({
      id: 't-1',
      status: TenantStatus.active,
      isDeleted: false,
    });
    const toggled = await service.toggleStatus('t-1');
    expect(toggled.status).toBe(TenantStatus.inactive);

    prisma.tenant.findFirst.mockResolvedValueOnce({
      id: 't-1',
      status: TenantStatus.inactive,
      isDeleted: false,
    });
    await service.remove('t-1');
    expect(prisma.tenant.update).toHaveBeenLastCalledWith({
      where: { id: 't-1' },
      data: { isDeleted: true, status: TenantStatus.inactive },
    });
  });
});
