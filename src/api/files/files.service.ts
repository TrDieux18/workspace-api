import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import {
  CloudinaryService,
  type UploadedBinaryFile,
} from '@/cloudinary/cloudinary.service';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly workspaceAccess: WorkspaceAccessService,
  ) {}

  async uploadAndSave(
    file: UploadedBinaryFile,
    userId: string,
    options?: { workspaceId?: string; folder?: string },
  ) {
    if (options?.workspaceId) {
      await this.workspaceAccess.verifyAccess(options.workspaceId, userId);
    }

    const uploaded = await this.cloudinaryService.uploadFile(file, {
      folder: options?.folder || 'ptit-uploads',
      resourceType: 'auto',
    });

    return this.prisma.file.create({
      data: {
        url: uploaded.url,
        originalName: file.originalname.slice(0, 255),
        fileName: file.originalname.slice(0, 255),
        mimeType: (file.mimetype || 'application/octet-stream').slice(0, 100),
        size: uploaded.bytes || file.size || 0,
        uploadedBy: userId,
        workspaceId: options?.workspaceId || null,
        metadata: {
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          format: uploaded.format,
          ...(uploaded.width !== undefined && { width: uploaded.width }),
          ...(uploaded.height !== undefined && { height: uploaded.height }),
        },
      },
    });
  }

  async findAll(userId: string, workspaceId?: string) {
    if (workspaceId) {
      await this.workspaceAccess.verifyAccess(workspaceId, userId);
      return this.prisma.file.findMany({
        where: { workspaceId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      });
    }

    return this.prisma.file.findMany({
      where: { uploadedBy: userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findByUser(targetUserId: string, actorId: string, actorRole: UserRole) {
    const isAdmin =
      actorRole === UserRole.SUPERADMIN || actorRole === UserRole.CNBM;
    if (targetUserId !== actorId && !isAdmin) {
      throw new ForbiddenException('Bạn không có quyền xem danh sách file của người dùng này');
    }

    return this.prisma.file.findMany({
      where: { uploadedBy: targetUserId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, actorId: string, actorRole: UserRole) {
    const file = await this.findOneOrThrow(id);
    const isAdmin =
      actorRole === UserRole.SUPERADMIN || actorRole === UserRole.CNBM;

    if (file.uploadedBy === actorId || isAdmin) {
      return file;
    }

    if (file.workspaceId) {
      await this.workspaceAccess.verifyAccess(file.workspaceId, actorId);
      return file;
    }

    throw new ForbiddenException('Bạn không có quyền truy cập file này');
  }

  async remove(id: string, userId: string) {
    const file = await this.findOneOrThrow(id);

    if (file.workspaceId) {
      if (file.uploadedBy !== userId) {
        await this.workspaceAccess.verifyAdmin(file.workspaceId, userId);
      }
    } else if (file.uploadedBy !== userId) {
      throw new ForbiddenException('Bạn không có quyền xóa file này');
    }

    await this.prisma.file.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    const meta = (file.metadata ?? {}) as Record<string, unknown>;
    const publicId = typeof meta.publicId === 'string' ? meta.publicId : null;
    const rawResourceType = meta.resourceType;
    const resourceType =
      rawResourceType === 'video' || rawResourceType === 'raw'
        ? rawResourceType
        : 'image';

    if (publicId) {
      try {
        await this.cloudinaryService.deleteFile(publicId, resourceType);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Failed to delete Cloudinary asset ${publicId}: ${msg}`);
      }
    }

    return {
      success: true,
      message: 'Xóa file thành công',
    };
  }

  private async findOneOrThrow(id: string) {
    const file = await this.prisma.file.findFirst({
      where: { id, deletedAt: null },
    });

    if (!file) {
      throw new NotFoundException('Không tìm thấy file');
    }

    return file;
  }
}
