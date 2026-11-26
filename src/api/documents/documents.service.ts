import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import {
  CreateDocumentDto,
  CreateFolderDto,
  QueryDocumentDto,
  UpdateDocumentDto,
} from './dto/document.dto';

@Injectable()
export class DocumentsService {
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
        name: dto.name,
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
        _count: { select: { documents: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async removeFolder(id: string, userId: string) {
    const folder = await this.prisma.documentFolder.findUnique({
      where: { id },
    });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục');
    await this.workspaceAccess.verifyAccess(folder.workspaceId, userId);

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
        createdById: userId,
        title: dto.title,
        description: dto.description,
        status: dto.status,
        type: dto.type,
        linkUrl: dto.linkUrl,
      },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        folder: true,
      },
    });
  }

  async findAll(query: QueryDocumentDto, userId: string) {
    await this.workspaceAccess.verifyAccess(query.workspaceId, userId);

    const where: any = {};
    if (query.folderId) {
      where.folderId = query.folderId;
    } else {
      // Lấy documents của workspace (có thể thông qua folder hoặc trực tiếp)
      where.OR = [
        { folder: { workspaceId: query.workspaceId } },
        { folderId: null },
      ];
    }

    if (query.search) {
      where.AND = [
        {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
          ],
        },
      ];
    }

    return this.prisma.document.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        folder: {
          select: { id: true, name: true },
        },
      },
    });
  }

  async findOne(id: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        updatedBy: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        folder: true,
      },
    });

    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    if (doc.folder?.workspaceId) {
      await this.workspaceAccess.verifyAccess(doc.folder.workspaceId, userId);
    }

    // Tăng lượt xem
    await this.prisma.document.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    return doc;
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
        ...(dto.title && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.folderId !== undefined && { folderId: dto.folderId }),
        ...(dto.status && { status: dto.status }),
        ...(dto.linkUrl !== undefined && { linkUrl: dto.linkUrl }),
        updatedById: userId,
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        updatedBy: { select: { id: true, name: true, email: true } },
      },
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
}
