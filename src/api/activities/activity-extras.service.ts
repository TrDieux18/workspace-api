import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { WorkspaceAccessService } from '@/common/workspace-access.service';
import { FilesService } from '@/api/files/files.service';
import { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import {
  ActivityLinkDto,
  CreateActivityFeedbackDto,
  CreateEventFeedbackDto,
  ToggleReactionDto,
  UpdateCommentDto,
} from './dto/activity-extras.dto';

const USER_BASIC_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
};

interface LinkPreviewMetadata {
  title: string;
  description?: string;
  thumbnail?: string;
  siteName?: string;
  favicon?: string;
}

@Injectable()
export class ActivityExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaceAccess: WorkspaceAccessService,
    private readonly filesService: FilesService,
  ) {}

  private async getActivityAndVerify(activityId: string, userId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true, workspaceId: true, name: true },
    });
    if (!activity) {
      throw new NotFoundException('Không tìm thấy task/hoạt động');
    }
    await this.workspaceAccess.verifyAccess(activity.workspaceId, userId);
    return activity;
  }

  // --- Comments, Replies & Reactions ---

  async getComments(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    return this.prisma.activityComment.findMany({
      where: { activityId, parentCommentId: null },
      include: {
        user: { select: USER_BASIC_SELECT },
        replies: {
          include: {
            user: { select: USER_BASIC_SELECT },
            reactions: { include: { user: { select: USER_BASIC_SELECT } } },
          },
          orderBy: { createdAt: 'asc' },
        },
        reactions: {
          include: { user: { select: USER_BASIC_SELECT } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getCommentReplies(activityId: string, commentId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    return this.prisma.activityComment.findMany({
      where: { activityId, parentCommentId: commentId },
      include: {
        user: { select: USER_BASIC_SELECT },
        reactions: { include: { user: { select: USER_BASIC_SELECT } } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateComment(
    activityId: string,
    commentId: string,
    dto: UpdateCommentDto,
    userId: string,
  ) {
    await this.getActivityAndVerify(activityId, userId);

    const comment = await this.prisma.activityComment.findFirst({
      where: { id: commentId, activityId },
    });
    if (!comment) {
      throw new NotFoundException('Không tìm thấy bình luận');
    }
    if (comment.userId !== userId) {
      throw new ForbiddenException('Chỉ người tạo mới có quyền sửa bình luận');
    }

    return this.prisma.activityComment.update({
      where: { id: commentId },
      data: {
        content: dto.content.trim(),
        isEdited: true,
        editedAt: new Date(),
      },
      include: {
        user: { select: USER_BASIC_SELECT },
        reactions: { include: { user: { select: USER_BASIC_SELECT } } },
      },
    });
  }

  async deleteComment(activityId: string, commentId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const comment = await this.prisma.activityComment.findFirst({
      where: { id: commentId, activityId },
    });
    if (!comment) {
      throw new NotFoundException('Không tìm thấy bình luận');
    }
    if (comment.userId !== userId) {
      throw new ForbiddenException('Chỉ người tạo mới có quyền xóa bình luận');
    }

    return this.prisma.activityComment.delete({ where: { id: commentId } });
  }

  async toggleReaction(
    activityId: string,
    commentId: string,
    dto: ToggleReactionDto,
    userId: string,
  ) {
    await this.getActivityAndVerify(activityId, userId);

    const comment = await this.prisma.activityComment.findFirst({
      where: { id: commentId, activityId },
      select: { id: true },
    });
    if (!comment) {
      throw new NotFoundException('Không tìm thấy bình luận');
    }

    const existing = await this.prisma.activityCommentReaction.findUnique({
      where: { userId_commentId: { userId, commentId } },
    });

    if (existing && existing.type === dto.type) {
      await this.prisma.activityCommentReaction.delete({ where: { id: existing.id } });
    } else if (existing) {
      await this.prisma.activityCommentReaction.update({
        where: { id: existing.id },
        data: { type: dto.type },
      });
    } else {
      await this.prisma.activityCommentReaction.create({
        data: {
          commentId,
          userId,
          type: dto.type,
        },
      });
    }

    return this.prisma.activityComment.findUnique({
      where: { id: commentId },
      include: {
        user: { select: USER_BASIC_SELECT },
        reactions: { include: { user: { select: USER_BASIC_SELECT } } },
      },
    });
  }

  // --- Links & Safe Metadata Preview ---

  private isSafeExternalUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('fe80')
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private async fetchLinkPreview(rawUrl: string): Promise<LinkPreviewMetadata> {
    const parsed = this.isSafeExternalUrl(rawUrl);
    if (!parsed) {
      return { title: rawUrl.slice(0, 255) };
    }

    const fallback: LinkPreviewMetadata = {
      title: parsed.hostname,
      siteName: parsed.hostname,
      favicon: `${parsed.origin}/favicon.ico`,
    };

    try {
      const res = await fetch(parsed.toString(), {
        method: 'GET',
        headers: { 'User-Agent': 'PTIT-LinkPreview/1.0' },
        signal: AbortSignal.timeout(3000),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/html')) {
        return fallback;
      }

      const html = (await res.text()).slice(0, 120000);
      const matchMeta = (key: string): string | undefined => {
        const re = new RegExp(
          `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
          'i',
        );
        return html.match(re)?.[1]?.trim();
      };
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();

      return {
        title: (matchMeta('og:title') || titleMatch || parsed.hostname).slice(0, 255),
        description: matchMeta('og:description') || matchMeta('description'),
        thumbnail: matchMeta('og:image'),
        siteName: (matchMeta('og:site_name') || parsed.hostname).slice(0, 255),
        favicon: fallback.favicon,
      };
    } catch {
      return fallback;
    }
  }

  async getLinks(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    return this.prisma.activityLink.findMany({
      where: { activityId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addLink(activityId: string, dto: ActivityLinkDto, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const preview = await this.fetchLinkPreview(dto.url);
    const link = await this.prisma.activityLink.create({
      data: {
        activityId,
        createdBy: userId,
        title: (dto.title?.trim() || preview.title || dto.url).slice(0, 255),
        url: dto.url.trim(),
        description: dto.description?.trim() || preview.description,
        thumbnail: preview.thumbnail,
        siteName: preview.siteName,
        siteDescription: preview.description,
        favicon: preview.favicon,
      },
    });

    await this.prisma.activityLog.create({
      data: {
        activityId,
        userId,
        action: 'add_link',
        message: `Đã gắn liên kết "${link.title}"`,
      },
    });

    return link;
  }

  async updateLink(
    activityId: string,
    linkId: string,
    dto: ActivityLinkDto,
    userId: string,
  ) {
    await this.getActivityAndVerify(activityId, userId);

    const existing = await this.prisma.activityLink.findFirst({
      where: { id: linkId, activityId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy liên kết');
    }

    const preview =
      dto.url && dto.url !== existing.url
        ? await this.fetchLinkPreview(dto.url)
        : undefined;

    return this.prisma.activityLink.update({
      where: { id: linkId },
      data: {
        url: dto.url.trim(),
        title: (dto.title?.trim() || preview?.title || existing.title).slice(0, 255),
        description: dto.description ?? preview?.description ?? existing.description,
        ...(preview && {
          thumbnail: preview.thumbnail,
          siteName: preview.siteName,
          siteDescription: preview.description,
          favicon: preview.favicon,
        }),
      },
    });
  }

  async removeLink(activityId: string, linkId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const existing = await this.prisma.activityLink.findFirst({
      where: { id: linkId, activityId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy liên kết');
    }

    return this.prisma.activityLink.delete({ where: { id: linkId } });
  }

  // --- Attached Files ---

  async getFiles(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    return this.prisma.activityFile.findMany({
      where: { activityId },
      include: { file: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async uploadFiles(
    activityId: string,
    files: UploadedBinaryFile[],
    userId: string,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất một tệp để tải lên');
    }

    const activity = await this.getActivityAndVerify(activityId, userId);
    const attached = [];

    for (const file of files) {
      const savedFile = await this.filesService.uploadAndSave(file, userId, {
        workspaceId: activity.workspaceId,
        folder: `activities/${activityId}`,
      });

      const activityFile = await this.prisma.activityFile.create({
        data: {
          activityId,
          fileId: savedFile.id,
        },
        include: { file: true },
      });
      attached.push(activityFile);
    }

    await this.prisma.activityLog.create({
      data: {
        activityId,
        userId,
        action: 'upload_files',
        message: `Đã đính kèm ${attached.length} tệp tin`,
      },
    });

    return attached;
  }

  async removeFile(activityId: string, fileIdOrRelationId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const relation = await this.prisma.activityFile.findFirst({
      where: {
        activityId,
        OR: [{ id: fileIdOrRelationId }, { fileId: fileIdOrRelationId }],
      },
    });

    if (!relation) {
      throw new NotFoundException('Không tìm thấy tệp đính kèm trong công việc');
    }

    return this.prisma.activityFile.delete({ where: { id: relation.id } });
  }

  // --- Internal Activity Feedback ---

  async getFeedbacks(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    return this.prisma.activityFeedback.findMany({
      where: { activityId },
      include: { user: { select: USER_BASIC_SELECT } },
      orderBy: { submittedAt: 'desc' },
    });
  }

  async createFeedback(
    activityId: string,
    dto: CreateActivityFeedbackDto,
    userId: string,
  ) {
    await this.getActivityAndVerify(activityId, userId);

    const feedback = await this.prisma.activityFeedback.create({
      data: {
        activityId,
        userId,
        content: dto.content.trim(),
      },
      include: { user: { select: USER_BASIC_SELECT } },
    });

    await this.prisma.activityLog.create({
      data: {
        activityId,
        userId,
        action: 'feedback',
        message: 'Đã gửi phản hồi nội bộ',
      },
    });

    return feedback;
  }

  // --- Public Event Feedback ---

  async getPublicEventInfo(activityId: string) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: {
        id: true,
        name: true,
        description: true,
        type: true,
        startTime: true,
        endTime: true,
        location: true,
        onlineLink: true,
      },
    });

    if (!activity) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    return activity;
  }

  async createEventFeedback(activityId: string, dto: CreateEventFeedbackDto) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true },
    });
    if (!activity) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.eventFeedback.findUnique({
      where: { activityId_email: { activityId, email } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Email này đã gửi đánh giá cho sự kiện này');
    }

    const created = await this.prisma.eventFeedback.create({
      data: {
        activityId,
        email,
        fullName: dto.fullName.trim(),
        studentId: dto.studentId.trim(),
        numPhone: dto.numPhone?.trim(),
        rating: dto.rating,
        comments: dto.comments?.trim(),
        image: dto.image?.trim(),
      },
    });

    return {
      ...created,
      rating: Number(created.rating),
    };
  }

  async getEventFeedbacks(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const rows = await this.prisma.eventFeedback.findMany({
      where: { activityId },
      orderBy: { submittedAt: 'desc' },
    });

    return rows.map((row) => ({
      ...row,
      rating: Number(row.rating),
    }));
  }

  async getEventFeedbackById(feedbackId: string, userId: string) {
    const feedback = await this.prisma.eventFeedback.findUnique({
      where: { id: feedbackId },
      include: { activity: { select: { workspaceId: true } } },
    });
    if (!feedback) {
      throw new NotFoundException('Không tìm thấy đánh giá sự kiện');
    }
    await this.workspaceAccess.verifyAccess(feedback.activity.workspaceId, userId);

    return {
      ...feedback,
      rating: Number(feedback.rating),
    };
  }

  async getEventFeedbackStats(activityId: string, userId: string) {
    await this.getActivityAndVerify(activityId, userId);

    const rows = await this.prisma.eventFeedback.findMany({
      where: { activityId },
      select: { rating: true },
    });

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let sum = 0;

    for (const row of rows) {
      const value = Number(row.rating);
      sum += value;
      const bucket = Math.min(5, Math.max(1, Math.round(value)));
      distribution[bucket] += 1;
    }

    const total = rows.length;
    const averageRating = total > 0 ? Number((sum / total).toFixed(2)) : 0;

    return {
      total,
      averageRating,
      distribution,
    };
  }
}
