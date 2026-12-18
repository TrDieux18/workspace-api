import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  WorkspaceMemberStatus,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { WorkspacesService } from './workspaces.service';

describe('WorkspacesService', () => {
  const createDeps = () => {
    const prisma = {
      workspace: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      workspaceMember: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
      },
      activityAssignee: {
        deleteMany: vi.fn(),
      },
      notification: {
        create: vi.fn(),
        createMany: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({ ownerId: 'owner-1' }),
      verifyAdmin: vi.fn().mockResolvedValue({ id: 'ws-1', name: 'Lab', ownerId: 'owner-1' }),
      verifyOwner: vi.fn().mockResolvedValue({ id: 'ws-1', ownerId: 'owner-1' }),
    };
    const mailService = {
      getFrontendUrl: vi.fn().mockReturnValue('http://localhost:3002'),
      sendWorkspaceInvitation: vi.fn().mockResolvedValue({ sent: true, id: 'mail-1' }),
    };
    const cloudinary = {
      uploadFile: vi.fn(),
    };
    const configService = {
      get: vi.fn().mockReturnValue('unit-test-secret'),
    };

    return {
      prisma,
      workspaceAccess,
      service: new WorkspacesService(
        prisma as never,
        workspaceAccess as never,
        mailService as never,
        cloudinary as never,
        configService as never,
      ),
    };
  };

  it('verifies a signed invite token for the matching user', async () => {
    const { service, prisma } = createDeps();
    const token = service.signInviteToken({
      workspaceId: 'ws-1',
      userId: 'user-2',
      role: WorkspaceRole.admin,
    });

    prisma.workspace.findUnique.mockResolvedValueOnce({ id: 'ws-1', name: 'Lab' });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(null);
    prisma.workspaceMember.upsert.mockResolvedValueOnce({});

    const res = await service.verifyInviteToken(token, 'user-2');
    expect(res).toEqual({
      message: 'Tham gia workspace thành công',
      workspaceId: 'ws-1',
      workspaceName: 'Lab',
      status: 'active',
    });
  });

  it('activates public inviteCode joins immediately and creates request_join for private', async () => {
    const { service, prisma } = createDeps();

    // Public workspace
    prisma.workspace.findUnique.mockResolvedValueOnce({
      id: 'ws-pub',
      name: 'Public WS',
      visibility: WorkspaceVisibility.public,
      ownerId: 'owner-1',
    });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(null);
    prisma.workspaceMember.upsert.mockResolvedValueOnce({});

    const pubRes = await service.verifyInviteToken('pubcode123', 'user-2');
    expect(pubRes.status).toBe('active');

    // Private workspace -> requestJoin
    prisma.workspace.findUnique
      .mockResolvedValueOnce({
        id: 'ws-priv',
        name: 'Private WS',
        visibility: WorkspaceVisibility.private,
        ownerId: 'owner-1',
      })
      .mockResolvedValueOnce({ id: 'ws-priv', name: 'Private WS' });
    prisma.workspaceMember.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    prisma.user.findUnique.mockResolvedValueOnce({ name: 'User Two', email: 'u2@test.com' });
    prisma.workspaceMember.upsert.mockResolvedValueOnce({ id: 'wm-1' });
    prisma.workspaceMember.findMany.mockResolvedValueOnce([{ userId: 'owner-1' }]);

    const privRes = await service.verifyInviteToken('privcode123', 'user-2');
    expect(privRes.status).toBe('pending');
  });

  it('transfers ownership atomically and blocks owner from leaving', async () => {
    const { service, prisma } = createDeps();

    prisma.workspaceMember.findFirst.mockResolvedValueOnce({
      id: 'wm-2',
      workspaceId: 'ws-1',
      userId: 'user-2',
      status: WorkspaceMemberStatus.active,
    });

    const transfer = await service.transferOwnership('ws-1', 'user-2', 'owner-1');
    expect(transfer.message).toContain('thành công');
    expect(prisma.workspace.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ws-1' },
        data: { ownerId: 'user-2' },
      }),
    );

    prisma.workspace.findUnique.mockResolvedValueOnce({ id: 'ws-1', ownerId: 'owner-1' });
    await expect(service.leaveWorkspace('ws-1', 'owner-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('blocks demoting the workspace owner via updateMemberRole', async () => {
    const { service } = createDeps();
    await expect(
      service.updateMemberRole(
        'ws-1',
        'owner-1',
        { role: WorkspaceRole.member },
        'owner-1',
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
