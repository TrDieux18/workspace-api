import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { DocumentStatus, DocumentType, type Prisma } from '@prisma/client';
import * as crypto from 'node:crypto';
import {
  CreateDocumentDto,
  CreateFolderDto,
  QueryDocumentDto,
  UpdateDocumentDto,
  UpdateFolderDto,
} from './dto/document.dto';

const FILE_SELECT = {
  id: true,
  url: true,
  originalName: true,
  fileName: true,
  mimeType: true,
  size: true,
} as const;

const DOCUMENT_INCLUDE = {
  createdBy: {
    select: { id: true, name: true, email: true, avatar: true },
  },
  updatedBy: {
    select: { id: true, name: true, email: true, avatar: true },
  },
  folder: {
    select: { id: true, name: true, workspaceId: true },
  },
  file: {
    select: FILE_SELECT,
  },
} as const;

export interface RandomHistoryEntry {
  randomId: string;
  folderId: string;
  folderName: string;
  documentId: string;
  title: string;
  fileUrl: string | null;
  fileName: string | null;
  pickedById: string;
  pickedAt: string;
}

const MAX_HISTORY_PER_FOLDER = 100;

@Injectable()
export class DocumentsService {
  // pt: in-memory ring buffer since Redis is intentionally omitted
  private readonly randomHistory = new Map<string, RandomHistoryEntry[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  // --- Folders ---
  async createFolder(dto: CreateFolderDto, userId: string) {
    await this.workspaceAccess.verifyAccess(dto.workspaceId, userId);

    return this.prisma.documentFolder.create({
      data: {
        workspaceId: dto.workspaceId,
        parentId: dto.parentId,
        name: dto.name.trim(),
      },
      include: {
        _count: { select: { documents: true, children: true } },
      },
    });
  }

  async findFolders(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    return this.prisma.documentFolder.findMany({
      where: { workspaceId },
      include: {
        _count: { select: { documents: true, children: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async findOneFolder(id: string, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id },
      include: {
        documents: {
          orderBy: { updatedAt: 'desc' },
          include: DOCUMENT_INCLUDE,
        },
        _count: { select: { documents: true, children: true } },
      },
    });

    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

    return folder;
  }

  async updateFolder(id: string, dto: UpdateFolderDto, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id },
    });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

    return this.prisma.documentFolder.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.parentId !== undefined && { parentId: dto.parentId }),
      },
      include: {
        _count: { select: { documents: true, children: true } },
      },
    });
  }

  async removeFolder(id: string, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id },
    });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

    this.randomHistory.delete(id);
    return this.prisma.documentFolder.delete({
      where: { id },
    });
  }

  // --- Documents ---
  async create(dto: CreateDocumentDto, userId: string) {
    await this.workspaceAccess.verifyAccess(dto.workspaceId, userId);

    return this.prisma.document.create({
      data: {
        folderId: dto.folderId,
        fileId: dto.fileId,
        createdById: userId,
        title: dto.title.trim(),
        description: dto.description,
        status: dto.status,
        type: dto.type,
        linkUrl: dto.linkUrl,
      },
      include: DOCUMENT_INCLUDE,
    });
  }

  async findAll(query: QueryDocumentDto, userId: string) {
    await this.workspaceAccess.verifyAccess(query.workspaceId, userId);

    const where: Prisma.DocumentWhereInput = query.folderId
      ? { folderId: query.folderId }
      : {
          OR: [
            { folder: { workspaceId: query.workspaceId } },
            { folderId: null },
          ],
        };

    if (query.search?.trim()) {
      const search = query.search.trim();
      where.AND = [
        {
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
          ],
        },
      ];
    }

    return this.prisma.document.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: DOCUMENT_INCLUDE,
    });
  }

  async findOne(id: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: DOCUMENT_INCLUDE,
    });

    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    if (doc.folder?.workspaceId) {
      await this.workspaceAccess.verifyAccess(doc.folder.workspaceId, userId);
    }

    return this.prisma.document.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
      include: DOCUMENT_INCLUDE,
    });
  }

  async update(id: string, dto: UpdateDocumentDto, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: { folder: true },
    });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    if (doc.folder?.workspaceId) {
      await this.workspaceAccess.verifyAccess(doc.folder.workspaceId, userId);
    }

    return this.prisma.document.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.folderId !== undefined && { folderId: dto.folderId }),
        ...(dto.fileId !== undefined && { fileId: dto.fileId }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.linkUrl !== undefined && { linkUrl: dto.linkUrl }),
        updatedById: userId,
      },
      include: DOCUMENT_INCLUDE,
    });
  }

  async remove(id: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: { folder: true },
    });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    if (doc.folder?.workspaceId) {
      await this.workspaceAccess.verifyAccess(doc.folder.workspaceId, userId);
    }

    return this.prisma.document.delete({
      where: { id },
    });
  }

  async download(id: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: DOCUMENT_INCLUDE,
    });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    if (doc.folder?.workspaceId) {
      await this.workspaceAccess.verifyAccess(doc.folder.workspaceId, userId);
    }

    const updated = await this.prisma.document.update({
      where: { id },
      data: { downloadCount: { increment: 1 } },
      include: DOCUMENT_INCLUDE,
    });

    const url = updated.file?.url || updated.linkUrl || null;
    if (!url) {
      throw new BadRequestException('Tài liệu này chưa có file hoặc liên kết để tải');
    }

    return {
      id: updated.id,
      title: updated.title,
      downloadCount: updated.downloadCount,
      url,
      fileName: updated.file?.originalName || updated.title,
      mimeType: updated.file?.mimeType || null,
    };
  }

  async getPublicDocument(id: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: {
        file: { select: FILE_SELECT },
        folder: { select: { id: true, name: true } },
      },
    });

    if (!doc || doc.status !== DocumentStatus.PUBLISHED) {
      throw new NotFoundException('Tài liệu không tồn tại hoặc chưa được xuất bản');
    }

    return {
      id: doc.id,
      title: doc.title,
      description: doc.description,
      type: doc.type,
      linkUrl: doc.linkUrl,
      folder: doc.folder,
      file: doc.file,
    };
  }

  // --- Exam Bank: Random & History ---
  async getRandomDocument(folderId: string, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id: folderId },
    });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

    const candidates = await this.prisma.document.findMany({
      where: {
        folderId,
        type: DocumentType.FILE,
        fileId: { not: null },
      },
      include: DOCUMENT_INCLUDE,
    });

    if (candidates.length === 0) {
      throw new BadRequestException('Thư mục này chưa có file đề thi nào');
    }

    const picked =
      candidates[crypto.randomInt(0, candidates.length)] ?? candidates[0];

    const entry: RandomHistoryEntry = {
      randomId: crypto.randomUUID(),
      folderId: folder.id,
      folderName: folder.name,
      documentId: picked.id,
      title: picked.title,
      fileUrl: picked.file?.url || null,
      fileName: picked.file?.originalName || null,
      pickedById: userId,
      pickedAt: new Date().toISOString(),
    };

    const list = this.randomHistory.get(folderId) ?? [];
    list.unshift(entry);
    if (list.length > MAX_HISTORY_PER_FOLDER) {
      list.length = MAX_HISTORY_PER_FOLDER;
    }
    this.randomHistory.set(folderId, list);

    return {
      ...entry,
      document: picked,
    };
  }

  async getFolderHistory(folderId: string, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id: folderId },
    });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

    const items = this.randomHistory.get(folderId) ?? [];
    return {
      folderId: folder.id,
      folderName: folder.name,
      total: items.length,
      items,
    };
  }

  async getAllHistory(workspaceId: string, userId: string) {
    await this.workspaceAccess.verifyAccess(workspaceId, userId);

    const folders = await this.prisma.documentFolder.findMany({
      where: { workspaceId },
      select: { id: true, name: true },
    });

    const folderHistories = folders
      .map((f) => {
        const items = this.randomHistory.get(f.id) ?? [];
        return {
          folderId: f.id,
          folderName: f.name,
          total: items.length,
          items,
        };
      })
      .filter((fh) => fh.total > 0);

    return {
      totalFolders: folderHistories.length,
      totalItems: folderHistories.reduce((acc, f) => acc + f.total, 0),
      folders: folderHistories,
    };
  }
}
