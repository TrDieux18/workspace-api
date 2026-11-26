import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { WorkspaceRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceAccessService } from './workspace-access.service';

describe('WorkspaceAccessService', () => {
  const createService = (workspace: unknown) => {
    const prisma = {
      workspace: {
        findUnique: vi.fn().mockResolvedValue(workspace),
      },
    };
    return new WorkspaceAccessService(prisma as never);
  };

  it('throws NotFoundException when workspace does not exist', async () => {
    const service = createService(null);
    await expect(service.verifyAccess('ws-1', 'user-1')).rejects.toThrow(NotFoundException);
  });

  it('allows workspace owner on verifyAccess', async () => {
    const ws = { id: 'ws-1', ownerId: 'user-1', members: [] };
    const service = createService(ws);
    await expect(service.verifyAccess('ws-1', 'user-1')).resolves.toBe(ws);
  });

  it('allows active member on verifyAccess', async () => {
    const ws = {
      id: 'ws-1',
      ownerId: 'owner-1',
      members: [{ userId: 'user-2', role: WorkspaceRole.member }],
    };
    const service = createService(ws);
    await expect(service.verifyAccess('ws-1', 'user-2')).resolves.toBe(ws);
  });

  it('throws ForbiddenException when non-member calls verifyAccess', async () => {
    const ws = { id: 'ws-1', ownerId: 'owner-1', members: [] };
    const service = createService(ws);
    await expect(service.verifyAccess('ws-1', 'stranger')).rejects.toThrow(ForbiddenException);
  });

  it('allows workspace admin and rejects plain member on verifyAdmin', async () => {
    const adminWs = {
      id: 'ws-1',
      ownerId: 'owner-1',
      members: [{ userId: 'admin-1', role: WorkspaceRole.admin }],
    };
    await expect(createService(adminWs).verifyAdmin('ws-1', 'admin-1')).resolves.toBe(adminWs);

    const memberWs = {
      id: 'ws-1',
      ownerId: 'owner-1',
      members: [{ userId: 'mem-1', role: WorkspaceRole.member }],
    };
    await expect(createService(memberWs).verifyAdmin('ws-1', 'mem-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('allows only owner on verifyOwner', async () => {
    const ws = { id: 'ws-1', ownerId: 'owner-1' };
    const service = createService(ws);
    await expect(service.verifyOwner('ws-1', 'owner-1')).resolves.toBe(ws);
    await expect(service.verifyOwner('ws-1', 'admin-1')).rejects.toThrow(ForbiddenException);
  });
});
