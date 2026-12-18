import { NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { FilesService } from './files.service';

describe('FilesService', () => {
  const createDeps = () => {
    const prisma = {
      file: {
        create: vi.fn().mockResolvedValue({
          id: 'file-1',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/test.pdf',
          originalName: 'test.pdf',
        }),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const cloudinary = {
      uploadFile: vi.fn().mockResolvedValue({
        url: 'https://res.cloudinary.com/demo/image/upload/v1/test.pdf',
        publicId: 'ptit-uploads/test',
        resourceType: 'raw',
        format: 'pdf',
        bytes: 1234,
      }),
      deleteFile: vi.fn().mockResolvedValue({ result: 'ok' }),
    };
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({}),
      verifyAdmin: vi.fn().mockResolvedValue({}),
    };
    return {
      prisma,
      cloudinary,
      workspaceAccess,
      service: new FilesService(
        prisma as never,
        cloudinary as never,
        workspaceAccess as never,
      ),
    };
  };

  it('uploads file to Cloudinary and persists File record', async () => {
    const { service, cloudinary, prisma, workspaceAccess } = createDeps();
    const res = await service.uploadAndSave(
      {
        originalname: 'test.pdf',
        mimetype: 'application/pdf',
        size: 1234,
        buffer: Buffer.from('pdf'),
      },
      'user-1',
      { workspaceId: 'ws-1' },
    );

    expect(workspaceAccess.verifyAccess).toHaveBeenCalledWith('ws-1', 'user-1');
    expect(cloudinary.uploadFile).toHaveBeenCalled();
    expect(prisma.file.create).toHaveBeenCalled();
    expect(res.id).toBe('file-1');
  });

  it('throws NotFoundException when file is missing', async () => {
    const { service } = createDeps();
    await expect(
      service.findOne('missing', 'user-1', UserRole.GV),
    ).rejects.toThrow(NotFoundException);
  });

  it('soft deletes file and destroys Cloudinary asset', async () => {
    const { service, prisma, cloudinary } = createDeps();
    prisma.file.findFirst.mockResolvedValueOnce({
      id: 'file-1',
      uploadedBy: 'user-1',
      workspaceId: null,
      metadata: { publicId: 'ptit-uploads/test', resourceType: 'raw' },
    });

    const res = await service.remove('file-1', 'user-1');
    expect(prisma.file.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'file-1' } }),
    );
    expect(cloudinary.deleteFile).toHaveBeenCalledWith('ptit-uploads/test', 'raw');
    expect(res.success).toBe(true);
  });
});
