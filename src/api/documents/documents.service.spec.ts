import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DocumentStatus, DocumentType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { DocumentsService } from './documents.service';

describe('DocumentsService', () => {
  const createDeps = () => {
    const prisma = {
      documentFolder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'folder-1',
          name: 'Lập trình Web',
          workspaceId: 'ws-1',
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      document: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
      },
    };
    const workspaceAccess = {
      verifyAccess: vi.fn().mockResolvedValue({}),
    };
    return {
      prisma,
      workspaceAccess,
      service: new DocumentsService(prisma as never, workspaceAccess as never),
    };
  };

  it('rejects getPublicDocument when document is DRAFT or missing', async () => {
    const { service, prisma } = createDeps();
    await expect(service.getPublicDocument('doc-1')).rejects.toThrow(NotFoundException);

    prisma.document.findUnique.mockResolvedValueOnce({
      id: 'doc-1',
      status: DocumentStatus.DRAFT,
    });
    await expect(service.getPublicDocument('doc-1')).rejects.toThrow(NotFoundException);
  });

  it('returns public document when PUBLISHED', async () => {
    const { service, prisma } = createDeps();
    prisma.document.findUnique.mockResolvedValueOnce({
      id: 'doc-1',
      title: 'Đề thi mẫu',
      description: null,
      type: DocumentType.FILE,
      status: DocumentStatus.PUBLISHED,
      linkUrl: null,
      folder: { id: 'folder-1', name: 'Web' },
      file: { id: 'f-1', url: 'https://cdn/test.pdf', originalName: 'test.pdf', mimeType: 'application/pdf', size: 100 },
    });

    const res = await service.getPublicDocument('doc-1');
    expect(res.title).toBe('Đề thi mẫu');
    expect(res.file?.url).toBe('https://cdn/test.pdf');
  });

  it('increments downloadCount on download', async () => {
    const { service, prisma } = createDeps();
    prisma.document.findUnique.mockResolvedValueOnce({
      id: 'doc-1',
      folder: { workspaceId: 'ws-1' },
    });
    prisma.document.update.mockResolvedValueOnce({
      id: 'doc-1',
      title: 'Doc 1',
      downloadCount: 3,
      linkUrl: null,
      file: { url: 'https://cdn/a.pdf', originalName: 'a.pdf', mimeType: 'application/pdf' },
    });

    const res = await service.download('doc-1', 'user-1');
    expect(res.downloadCount).toBe(3);
    expect(res.url).toBe('https://cdn/a.pdf');
  });

  it('picks random document and records folder history', async () => {
    const { service, prisma } = createDeps();
    prisma.document.findMany.mockResolvedValueOnce([
      {
        id: 'doc-1',
        title: 'Đề 1',
        file: { url: 'https://cdn/de1.pdf', originalName: 'de1.pdf' },
      },
    ]);

    const picked = await service.getRandomDocument('folder-1', 'user-1');
    expect(picked.documentId).toBe('doc-1');

    const history = await service.getFolderHistory('folder-1', 'user-1');
    expect(history.total).toBe(1);
    expect(history.items[0].documentId).toBe('doc-1');
  });

  it('throws BadRequestException when folder has no FILE documents for random', async () => {
    const { service } = createDeps();
    await expect(service.getRandomDocument('folder-1', 'user-1')).rejects.toThrow(
      BadRequestException,
    );
  });
});
