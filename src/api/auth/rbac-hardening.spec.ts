import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { FilesService } from '../files/files.service';
import { StagesService } from '../stages/stages.service';
import { UsersService } from '../users/users.service';

describe('RBAC & IDOR Hardening', () => {
  describe('StagesService', () => {
    it('requires workspace access on read and workspace admin on mutations', async () => {
      const workspaceAccess = {
        verifyAccess: vi.fn().mockResolvedValue({}),
        verifyAdmin: vi.fn().mockResolvedValue({}),
      };
      const prisma = {
        stage: {
          findMany: vi.fn().mockResolvedValue([]),
          findUnique: vi.fn().mockResolvedValue({
            id: 'stage-1',
            workspaceId: 'ws-1',
          }),
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 'stage-2' }),
          count: vi.fn().mockResolvedValue(1),
          update: vi.fn().mockResolvedValue({ id: 'stage-1' }),
        },
        $transaction: vi.fn().mockResolvedValue([]),
      };

      const service = new StagesService(prisma as never, workspaceAccess as never);

      await service.findAll('ws-1', 'user-1');
      expect(workspaceAccess.verifyAccess).toHaveBeenCalledWith('ws-1', 'user-1');

      await service.create(
        { workspaceId: 'ws-1', title: 'QA' } as never,
        'admin-1',
      );
      expect(workspaceAccess.verifyAdmin).toHaveBeenCalledWith('ws-1', 'admin-1');

      prisma.stage.count.mockResolvedValueOnce(0);
      await expect(
        service.reorder(
          {
            workspaceId: 'ws-1',
            stages: [{ id: 'foreign-stage', position: 0 }],
          },
          'admin-1',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('FilesService', () => {
    it('blocks cross-user and non-member file lookups', async () => {
      const workspaceAccess = {
        verifyAccess: vi.fn().mockRejectedValue(new ForbiddenException('Denied')),
        verifyAdmin: vi.fn(),
      };
      const prisma = {
        file: {
          findMany: vi.fn().mockResolvedValue([]),
          findFirst: vi.fn().mockResolvedValue({
            id: 'file-1',
            uploadedBy: 'owner-1',
            workspaceId: null,
          }),
        },
      };

      const service = new FilesService(
        prisma as never,
        {} as never,
        workspaceAccess as never,
      );

      await expect(
        service.findByUser('other-user', 'gv-user', UserRole.GV),
      ).rejects.toThrow(ForbiddenException);

      await service.findByUser('gv-user', 'gv-user', UserRole.GV);
      expect(prisma.file.findMany).toHaveBeenCalledTimes(1);

      await expect(
        service.findOne('file-1', 'other-gv', UserRole.GV),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('UsersService', () => {
    it('enforces self/admin read guard and prevents peer CNBM escalation', async () => {
      const prisma = {
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValueOnce({ id: 'u-2', role: UserRole.GV })
            .mockResolvedValueOnce({ id: 'u-cnbm-2', role: UserRole.CNBM })
            .mockResolvedValueOnce({ id: 'u-gv', role: UserRole.GV }),
          update: vi.fn().mockResolvedValue({ id: 'u-gv' }),
        },
      };

      const service = new UsersService(prisma as never);

      await expect(
        service.findOne('u-2', 'gv-1', UserRole.GV),
      ).rejects.toThrow(ForbiddenException);

      const selfProfile = await service.findOne('u-2', 'u-2', UserRole.GV);
      expect(selfProfile.id).toBe('u-2');

      await expect(
        service.update('u-cnbm-2', { name: 'Hack' }, 'cnbm-1', UserRole.CNBM),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          'u-gv',
          { role: UserRole.CNBM },
          'cnbm-1',
          UserRole.CNBM,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
