import { ConflictException } from '@nestjs/common';
import { ActivityStatus, ReactionType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { ActivitiesService } from './activities.service';
import { ActivityExtrasService } from './activity-extras.service';

describe('Activities Phase 4 Services', () => {
  it('computes combined subtask and checklist progress percentage', async () => {
    const prisma = {
      activity: {
        findUnique: vi.fn().mockResolvedValue({ workspaceId: 'ws-1' }),
        findMany: vi.fn().mockResolvedValue([
          { status: ActivityStatus.completed },
          { status: ActivityStatus.in_progress },
        ]),
      },
      activityChecklistItem: {
        findMany: vi.fn().mockResolvedValue([{ isDone: true }, { isDone: true }]),
      },
    };
    const workspaceAccess = { verifyAccess: vi.fn().mockResolvedValue({}) };
    const service = new ActivitiesService(prisma as never, workspaceAccess as never);

    const progress = await service.getProgress('act-1', 'user-1');
    expect(progress).toEqual({
      totalSubTasks: 2,
      completedSubTasks: 1,
      totalChecklistItems: 2,
      completedChecklistItems: 2,
      percentage: 75,
    });
  });

  it('adds, updates, and removes comment reactions when toggled', async () => {
    const prisma = {
      activity: {
        findUnique: vi.fn().mockResolvedValue({ id: 'act-1', workspaceId: 'ws-1' }),
      },
      activityComment: {
        findFirst: vi.fn().mockResolvedValue({ id: 'cmt-1' }),
        findUnique: vi.fn().mockResolvedValue({ id: 'cmt-1', reactions: [] }),
      },
      activityCommentReaction: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const workspaceAccess = { verifyAccess: vi.fn().mockResolvedValue({}) };
    const filesService = {};
    const extras = new ActivityExtrasService(
      prisma as never,
      workspaceAccess as never,
      filesService as never,
    );

    // 1. Create new reaction
    prisma.activityCommentReaction.findUnique.mockResolvedValueOnce(null);
    await extras.toggleReaction('act-1', 'cmt-1', { type: ReactionType.like }, 'u-1');
    expect(prisma.activityCommentReaction.create).toHaveBeenCalled();

    // 2. Switch reaction type
    prisma.activityCommentReaction.findUnique.mockResolvedValueOnce({
      id: 'rx-1',
      type: ReactionType.like,
    });
    await extras.toggleReaction('act-1', 'cmt-1', { type: ReactionType.love }, 'u-1');
    expect(prisma.activityCommentReaction.update).toHaveBeenCalledWith({
      where: { id: 'rx-1' },
      data: { type: ReactionType.love },
    });

    // 3. Remove reaction if same type clicked again
    prisma.activityCommentReaction.findUnique.mockResolvedValueOnce({
      id: 'rx-1',
      type: ReactionType.love,
    });
    await extras.toggleReaction('act-1', 'cmt-1', { type: ReactionType.love }, 'u-1');
    expect(prisma.activityCommentReaction.delete).toHaveBeenCalledWith({
      where: { id: 'rx-1' },
    });
  });

  it('prevents duplicate event feedback per email and calculates rating stats', async () => {
    const prisma = {
      activity: {
        findUnique: vi.fn().mockResolvedValue({ id: 'evt-1', workspaceId: 'ws-1' }),
      },
      eventFeedback: {
        findUnique: vi.fn().mockResolvedValueOnce({ id: 'ef-1' }),
        findMany: vi.fn().mockResolvedValueOnce([
          { rating: 5 },
          { rating: 4 },
          { rating: 4.5 },
        ]),
      },
    };
    const workspaceAccess = { verifyAccess: vi.fn().mockResolvedValue({}) };
    const extras = new ActivityExtrasService(
      prisma as never,
      workspaceAccess as never,
      {} as never,
    );

    await expect(
      extras.createEventFeedback('evt-1', {
        email: 'sv@fpt.edu.vn',
        fullName: 'Sinh Vien',
        studentId: 'PH12345',
        rating: 5,
      }),
    ).rejects.toThrow(ConflictException);

    const stats = await extras.getEventFeedbackStats('evt-1', 'user-1');
    expect(stats.total).toBe(3);
    expect(stats.averageRating).toBe(4.5);
    expect(stats.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 });
  });
});
