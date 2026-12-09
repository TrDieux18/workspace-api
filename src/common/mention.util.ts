import { WorkspaceMemberStatus } from '@prisma/client';
import type { PrismaService } from '@/prisma/prisma.service';

/** Extracts unique lowercase `@handle` tokens from freeform comment/chat text. */
export function extractMentionHandles(content: string): string[] {
  const handles = new Set<string>();
  const regex = /@([a-zA-Z0-9._-]{2,64})/g;
  for (const match of content.matchAll(regex)) {
    handles.add(match[1].toLowerCase());
  }
  return Array.from(handles);
}

/** Resolves active workspace member user IDs matching `@username` or email prefix. */
export async function resolveMentionedUserIds(
  prisma: Pick<PrismaService, 'workspaceMember'>,
  workspaceId: string,
  content: string,
  excludeUserId: string,
): Promise<string[]> {
  const handles = extractMentionHandles(content);
  if (handles.length === 0) return [];

  const handleSet = new Set(handles);
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId, status: WorkspaceMemberStatus.active },
    select: {
      user: { select: { id: true, username: true, email: true } },
    },
  });

  const mentionedUserIds = new Set<string>();
  for (const member of members) {
    const memberUser = member.user;
    if (!memberUser || memberUser.id === excludeUserId) continue;

    const username = memberUser.username?.trim().toLowerCase();
    const emailPrefix = memberUser.email
      ?.split('@')[0]
      ?.trim()
      .toLowerCase();

    if (
      (username && handleSet.has(username)) ||
      (emailPrefix && handleSet.has(emailPrefix))
    ) {
      mentionedUserIds.add(memberUser.id);
    }
  }

  return Array.from(mentionedUserIds);
}
