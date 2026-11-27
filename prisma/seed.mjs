import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function addHours(base, hours) {
  return new Date(base.getTime() + hours * 60 * 60 * 1000);
}

function addDays(base, days) {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

function getCalendarDateInHanoi(date) {
  const isoDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return new Date(`${isoDate}T00:00:00.000Z`);
}

async function ensureSemester(data) {
  const existing = await prisma.semester.findFirst({
    where: { name: data.name, year: data.year },
  });
  if (existing) return existing;
  return prisma.semester.create({ data });
}

async function ensureSemesterBlock(semesterId, name) {
  const existing = await prisma.semesterBlock.findFirst({
    where: { semesterId, name },
  });
  if (existing) return existing;
  return prisma.semesterBlock.create({ data: { semesterId, name } });
}

async function ensureStage(workspaceId, stageData) {
  const existing = await prisma.stage.findFirst({
    where: { workspaceId, title: stageData.title },
  });
  if (existing) return existing;
  return prisma.stage.create({ data: { workspaceId, ...stageData } });
}

async function ensureActivity(where, data) {
  const existing = await prisma.activity.findFirst({ where });
  if (existing) return existing;
  return prisma.activity.create({ data });
}

async function ensureFolder(workspaceId, name, parentId = null) {
  const existing = await prisma.documentFolder.findFirst({
    where: { workspaceId, name, parentId },
  });
  if (existing) return existing;
  return prisma.documentFolder.create({
    data: { workspaceId, name, parentId },
  });
}

async function main() {
  const now = new Date();
  console.log('Starting idempotent PTIT database seed...');

  // 1. Tenants
  const tenantsData = [
    {
      code: 'PTIT_HN',
      name: 'Học viện Công nghệ Bưu chính Viễn thông - Cơ sở Hà Nội',
      address: 'Km10, Đường Nguyễn Trãi, Q. Hà Đông, Hà Nội',
      status: 'active',
      schemaName: 'tenant_ptit_hn',
    },
    {
      code: 'PTIT_HCM',
      name: 'Học viện Công nghệ Bưu chính Viễn thông - Cơ sở TP.HCM',
      address: '11 Nguyễn Đình Chiểu, Quận 1, TP. Hồ Chí Minh',
      status: 'active',
      schemaName: 'tenant_ptit_hcm',
    },
    {
      code: 'PTIT_DN',
      name: 'Trung tâm Đào tạo PTIT - Khu vực Miền Trung',
      address: 'Đà Nẵng',
      status: 'pending',
      schemaName: 'tenant_ptit_dn',
    },
  ];

  const tenants = new Map();
  for (const t of tenantsData) {
    const record = await prisma.tenant.upsert({
      where: { code: t.code },
      update: {},
      create: t,
    });
    tenants.set(t.code, record);
  }
  const primaryTenant = tenants.get('PTIT_HN');

  // 2. Demo Users (never overwrite existing passwords/roles)
  const adminPasswordHash = await argon2.hash('Admin@123');
  const demoPasswordHash = await argon2.hash('Demo@123');

  const demoUsersInput = [
    {
      email: 'superadmin@ptit.edu.vn',
      username: 'superadmin',
      name: 'Quản trị Hệ thống PTIT',
      role: 'SUPERADMIN',
      phone: '0901000001',
      major: 'Quản trị hệ thống',
      password: adminPasswordHash,
      tenantId: primaryTenant.id,
    },
    {
      email: 'cnbm.cntt@ptit.edu.vn',
      username: 'cnbm_cntt',
      name: 'Nguyễn Minh Hoàng',
      role: 'CNBM',
      phone: '0901000002',
      major: 'Công nghệ thông tin',
      password: demoPasswordHash,
      tenantId: primaryTenant.id,
    },
    {
      email: 'tm.web@ptit.edu.vn',
      username: 'tm_web',
      name: 'Lê Thu Trang',
      role: 'TM',
      phone: '0901000003',
      major: 'Công nghệ phần mềm',
      password: demoPasswordHash,
      tenantId: primaryTenant.id,
    },
    {
      email: 'anhnv@ptit.edu.vn',
      username: 'anhnv',
      name: 'Nguyễn Văn Anh',
      role: 'GV',
      phone: '0901000004',
      major: 'Khoa học máy tính',
      password: demoPasswordHash,
      tenantId: primaryTenant.id,
    },
    {
      email: 'linhnt@ptit.edu.vn',
      username: 'linhnt',
      name: 'Nguyễn Thị Linh',
      role: 'GV',
      phone: '0901000005',
      major: 'Hệ thống thông tin',
      password: demoPasswordHash,
      tenantId: primaryTenant.id,
    },
    {
      email: 'ducpm@ptit.edu.vn',
      username: 'ducpm',
      name: 'Phạm Minh Đức',
      role: 'GV',
      phone: '0901000006',
      major: 'An toàn thông tin',
      password: demoPasswordHash,
      tenantId: primaryTenant.id,
    },
  ];

  const users = new Map();
  for (const u of demoUsersInput) {
    const record = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: u,
    });
    users.set(u.username, record);
  }

  const existingOwner = await prisma.user.findUnique({
    where: { email: 'trandieux18@gmail.com' },
  });

  const superadmin = users.get('superadmin');
  const cnbm = existingOwner || users.get('cnbm_cntt');
  const cnbmDemo = users.get('cnbm_cntt');
  const tm = users.get('tm_web');
  const anhnv = users.get('anhnv');
  const linhnt = users.get('linhnt');
  const ducpm = users.get('ducpm');

  // 3. Semesters & Blocks
  const semSummer = await ensureSemester({
    name: 'Summer 2026',
    year: 2026,
    startDate: new Date('2026-05-01T00:00:00.000Z'),
    endDate: new Date('2026-08-31T23:59:59.000Z'),
    description: 'Học kỳ Hè năm 2026',
    status: 'Completed',
  });
  const semFall = await ensureSemester({
    name: 'Fall 2026',
    year: 2026,
    startDate: new Date('2026-09-01T00:00:00.000Z'),
    endDate: new Date('2026-12-31T23:59:59.000Z'),
    description: 'Học kỳ I năm học 2026-2027 - Khoa CNTT1 PTIT',
    status: 'Ongoing',
  });
  const semSpring = await ensureSemester({
    name: 'Spring 2027',
    year: 2027,
    startDate: new Date('2027-01-10T00:00:00.000Z'),
    endDate: new Date('2027-04-30T23:59:59.000Z'),
    description: 'Học kỳ II năm học 2026-2027 (dự kiến)',
    status: 'Upcoming',
  });

  for (const sem of [semSummer, semFall, semSpring]) {
    await ensureSemesterBlock(sem.id, 'Block 1');
    await ensureSemesterBlock(sem.id, 'Block 2');
  }

  // 4. Demo Workspaces, View Settings, Stages & Members
  const wsSoftware = await prisma.workspace.upsert({
    where: { inviteCode: 'DEMO_SW_2026' },
    update: {},
    create: {
      name: 'Bộ môn Công nghệ Phần mềm - PTIT',
      description:
        'Không gian điều phối giảng dạy, ra đề thi, phản biện học liệu và công tác bộ môn Fall 2026.',
      visibility: 'private',
      inviteCode: 'DEMO_SW_2026',
      ownerId: cnbm.id,
    },
  });

  const wsEvents = await prisma.workspace.upsert({
    where: { inviteCode: 'DEMO_EVT_2026' },
    update: {},
    create: {
      name: 'Sự kiện & Học thuật CNTT PTIT',
      description:
        'Tổ chức seminar, workshop chuyên đề doanh nghiệp, hackathon và khảo sát phản hồi sinh viên.',
      visibility: 'public',
      inviteCode: 'DEMO_EVT_2026',
      ownerId: cnbm.id,
    },
  });

  for (const ws of [wsSoftware, wsEvents]) {
    await prisma.workspaceViewSetting.upsert({
      where: { workspaceId: ws.id },
      update: {},
      create: {
        workspaceId: ws.id,
        cardSize: 'medium',
        stackFields: false,
        showEmptyFields: false,
        maxVisibleAssignees: 3,
      },
    });
  }

  const stageSpecs = [
    {
      key: 'todo',
      title: 'Cần làm',
      position: 0,
      color: '#64748B',
      stageGroup: 'not_started',
      isBuiltIn: true,
      groupPosition: 0,
      isCompleted: false,
      isOverdue: false,
    },
    {
      key: 'doing',
      title: 'Đang thực hiện',
      position: 1,
      color: '#3B82F6',
      stageGroup: 'active',
      isBuiltIn: true,
      groupPosition: 1,
      isCompleted: false,
      isOverdue: false,
    },
    {
      key: 'review',
      title: 'Đang duyệt',
      position: 2,
      color: '#F59E0B',
      stageGroup: 'active',
      isBuiltIn: false,
      groupPosition: 2,
      isCompleted: false,
      isOverdue: false,
    },
    {
      key: 'done',
      title: 'Hoàn thành',
      position: 3,
      color: '#10B981',
      stageGroup: 'done',
      isBuiltIn: true,
      groupPosition: 3,
      isCompleted: true,
      isOverdue: false,
    },
    {
      key: 'overdue',
      title: 'OVERDUE',
      position: 4,
      color: '#EF4444',
      stageGroup: 'active',
      isBuiltIn: true,
      groupPosition: 4,
      isCompleted: false,
      isOverdue: true,
    },
  ];

  const swStages = {};
  const evtStages = {};
  for (const spec of stageSpecs) {
    const { key, ...stagePayload } = spec;
    swStages[key] = await ensureStage(wsSoftware.id, stagePayload);
    evtStages[key] = await ensureStage(wsEvents.id, stagePayload);
  }

  const swMembers = [
    { userId: cnbm.id, role: 'owner', status: 'active', type: 'normal' },
    ...(cnbmDemo.id !== cnbm.id
      ? [{ userId: cnbmDemo.id, role: 'admin', status: 'active', type: 'normal' }]
      : []),
    { userId: superadmin.id, role: 'admin', status: 'active', type: 'normal' },
    { userId: tm.id, role: 'admin', status: 'active', type: 'normal' },
    { userId: anhnv.id, role: 'member', status: 'active', type: 'normal' },
    { userId: linhnt.id, role: 'member', status: 'active', type: 'normal' },
    { userId: ducpm.id, role: 'member', status: 'active', type: 'normal' },
  ];

  for (const m of swMembers) {
    await prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: { workspaceId: wsSoftware.id, userId: m.userId },
      },
      update: {},
      create: { workspaceId: wsSoftware.id, ...m },
    });
  }

  const evtMembers = [
    { userId: cnbm.id, role: 'owner', status: 'active', type: 'normal' },
    { userId: tm.id, role: 'admin', status: 'active', type: 'normal' },
    { userId: anhnv.id, role: 'member', status: 'active', type: 'normal' },
    { userId: linhnt.id, role: 'member', status: 'pending', type: 'invite' },
    {
      userId: ducpm.id,
      role: 'member',
      status: 'pending',
      type: 'request_join',
    },
  ];

  for (const m of evtMembers) {
    await prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: { workspaceId: wsEvents.id, userId: m.userId },
      },
      update: {},
      create: { workspaceId: wsEvents.id, ...m },
    });
  }

  // 5. Activity Categories
  const categoryNames = [
    {
      name: 'Giảng dạy',
      description: 'Soạn bài giảng, chấm bài và theo dõi tiến độ lớp học',
    },
    {
      name: 'Đề thi & Khảo thí',
      description: 'Biên soạn, phản biện ngân hàng đề và coi thi',
    },
    {
      name: 'Sự kiện & Workshop',
      description: 'Hội thảo chuyên đề, talkshow doanh nghiệp và ngoại khóa',
    },
    {
      name: 'Hành chính Bộ môn',
      description: 'Báo cáo tuần, phân công chuyên môn và họp bộ môn',
    },
  ];
  const categories = new Map();
  for (const cat of categoryNames) {
    const record = await prisma.activityCategory.upsert({
      where: { name: cat.name },
      update: {},
      create: cat,
    });
    categories.set(cat.name, record);
  }

  // 6. Activities (Tasks + Events + Subtasks + Collaboration)
  const actSpecs = [
    {
      key: 'act-exam-web206',
      workspaceId: wsSoftware.id,
      stageId: swStages.doing.id,
      categoryId: categories.get('Đề thi & Khảo thí').id,
      semesterId: semFall.id,
      name: 'Biên soạn & phản biện ngân hàng đề thi WEB206',
      type: 'task',
      description:
        'Hoàn thiện 3 bộ đề thực hành React + TypeScript kèm rubric chấm điểm cho học kỳ Fall 2026.',
      priority: 'high',
      status: 'in_progress',
      startTime: addDays(now, -2),
      endTime: addHours(now, 14),
      mandatory: true,
      estimateTime: 240,
      position: 0,
      assigneeIds: [cnbm.id, anhnv.id, tm.id],
    },
    {
      key: 'act-overdue-report',
      workspaceId: wsSoftware.id,
      stageId: swStages.overdue.id,
      categoryId: categories.get('Hành chính Bộ môn').id,
      semesterId: semFall.id,
      name: 'Tổng hợp điểm chuyên cần giữa kỳ các lớp CNTT',
      type: 'task',
      description:
        'Rà soát danh sách sinh viên cảnh báo vắng quá 20% số buổi để gửi phòng Giáo vụ PTIT.',
      priority: 'urgent',
      status: 'overdue',
      startTime: addDays(now, -6),
      endTime: addDays(now, -2),
      mandatory: true,
      estimateTime: 120,
      position: 0,
      assigneeIds: [anhnv.id, ducpm.id],
    },
    {
      key: 'act-review-slide',
      workspaceId: wsSoftware.id,
      stageId: swStages.review.id,
      categoryId: categories.get('Giảng dạy').id,
      semesterId: semFall.id,
      name: 'Cập nhật slide bài giảng Next.js 16 & App Router',
      type: 'task',
      description:
        'Bổ sung ví dụ BFF proxy, Server Components và React 19 hooks vào học liệu chính thức.',
      priority: 'medium',
      status: 'in_progress',
      startTime: addDays(now, -1),
      endTime: addDays(now, 3),
      mandatory: false,
      estimateTime: 180,
      position: 0,
      assigneeIds: [tm.id, cnbm.id],
    },
    {
      key: 'act-plan-spring',
      workspaceId: wsSoftware.id,
      stageId: swStages.todo.id,
      categoryId: categories.get('Hành chính Bộ môn').id,
      semesterId: semSpring.id,
      name: 'Lập kế hoạch phân công giảng dạy Spring 2027',
      type: 'task',
      description:
        'Thu thập nguyện vọng môn học và cân đối giờ chuẩn cho toàn bộ giảng viên bộ môn.',
      priority: 'medium',
      status: 'new',
      startTime: addDays(now, 1),
      endTime: addDays(now, 7),
      mandatory: true,
      estimateTime: 300,
      position: 0,
      assigneeIds: [cnbm.id, linhnt.id],
    },
    {
      key: 'act-today-check',
      workspaceId: wsSoftware.id,
      stageId: swStages.todo.id,
      categoryId: categories.get('Giảng dạy').id,
      semesterId: semFall.id,
      name: 'Chốt danh sách đồ án tốt nghiệp đợt cuối Fall 2026',
      type: 'task',
      description:
        'Xác nhận giảng viên hướng dẫn và tên đề tài của 18 nhóm sinh viên khóa D22.',
      priority: 'high',
      status: 'in_progress',
      startTime: addHours(now, -2),
      endTime: addHours(now, 5),
      mandatory: true,
      estimateTime: 90,
      position: 1,
      assigneeIds: [cnbm.id, anhnv.id],
    },
    {
      key: 'act-done-rubric',
      workspaceId: wsSoftware.id,
      stageId: swStages.done.id,
      categoryId: categories.get('Đề thi & Khảo thí').id,
      semesterId: semFall.id,
      name: 'Chuẩn hóa phiếu chấm bảo vệ Assignment MOB104',
      type: 'task',
      description: 'Đã thống nhất tiêu chí đánh giá UI/UX và tích hợp API.',
      priority: 'low',
      status: 'completed',
      startTime: addDays(now, -10),
      endTime: addDays(now, -4),
      mandatory: false,
      estimateTime: 90,
      position: 0,
      assigneeIds: [linhnt.id, ducpm.id],
    },
    {
      key: 'act-done-syllabus',
      workspaceId: wsSoftware.id,
      stageId: swStages.done.id,
      categoryId: categories.get('Giảng dạy').id,
      semesterId: semSummer.id,
      name: 'Nghiệm thu học liệu môn Kiểm thử tự động',
      type: 'task',
      description: 'Đã tải lên bộ kiểm thử mẫu Playwright & Vitest vào kho học liệu.',
      priority: 'medium',
      status: 'completed',
      startTime: addDays(now, -20),
      endTime: addDays(now, -12),
      mandatory: false,
      estimateTime: 150,
      position: 1,
      assigneeIds: [ducpm.id, cnbm.id],
    },
    {
      key: 'evt-workshop-ai',
      workspaceId: wsEvents.id,
      stageId: evtStages.doing.id,
      categoryId: categories.get('Sự kiện & Workshop').id,
      semesterId: semFall.id,
      name: 'Workshop: AI Agent trong quy trình phát triển phần mềm',
      type: 'event',
      description:
        'Chia sẻ thực tế ứng dụng AI Coding Assistant, kiểm thử tự động và quy trình review code cho sinh viên PTIT.',
      priority: 'high',
      status: 'in_progress',
      startTime: addDays(now, 2),
      endTime: addDays(now, 2),
      location: 'Hội trường A2 - Cơ sở Hà Đông PTIT',
      onlineLink: 'https://meet.google.com/ptit-ai-workshop',
      mandatory: true,
      estimateTime: 120,
      instructorCount: 4,
      studentCount: 180,
      position: 0,
      assigneeIds: [cnbm.id, tm.id, anhnv.id],
    },
    {
      key: 'evt-hackathon',
      workspaceId: wsEvents.id,
      stageId: evtStages.todo.id,
      categoryId: categories.get('Sự kiện & Workshop').id,
      semesterId: semFall.id,
      name: 'PTIT Hackathon Mini - Xây dựng công cụ học tập thông minh',
      type: 'event',
      description: 'Cuộc thi lập trình 24h dành cho sinh viên Khoa CNTT PTIT.',
      priority: 'medium',
      status: 'new',
      startTime: addDays(now, 10),
      endTime: addDays(now, 11),
      location: 'Sảnh tòa A2 - Cơ sở Hà Đông PTIT',
      mandatory: false,
      estimateTime: 480,
      instructorCount: 6,
      studentCount: 120,
      position: 0,
      assigneeIds: [tm.id, linhnt.id],
    },
    {
      key: 'evt-defense-review',
      workspaceId: wsEvents.id,
      stageId: evtStages.review.id,
      categoryId: categories.get('Sự kiện & Workshop').id,
      semesterId: semFall.id,
      name: 'Hội đồng bảo vệ thử Dự án tốt nghiệp CNTT',
      type: 'event',
      description: 'Buổi tổng duyệt thuyết trình và demo sản phẩm trước hội đồng doanh nghiệp.',
      priority: 'high',
      status: 'in_progress',
      startTime: addDays(now, 4),
      endTime: addDays(now, 4),
      location: 'Phòng Lab A3-302',
      onlineLink: 'https://meet.google.com/ptit-defense-demo',
      mandatory: true,
      estimateTime: 240,
      instructorCount: 5,
      studentCount: 60,
      position: 0,
      assigneeIds: [cnbm.id, ducpm.id],
    },
  ];

  const activities = new Map();
  for (const spec of actSpecs) {
    const { key, assigneeIds, ...payload } = spec;
    const act = await ensureActivity(
      { workspaceId: payload.workspaceId, name: payload.name },
      payload,
    );
    activities.set(key, act);

    for (const [idx, uid] of assigneeIds.entries()) {
      await prisma.activityAssignee.upsert({
        where: { activityId_userId: { activityId: act.id, userId: uid } },
        update: {},
        create: {
          activityId: act.id,
          userId: uid,
          role: idx === 0 ? 'owner' : 'collaborator',
          status: 'accepted',
          assignedBy: cnbm.id,
          assignedAt: now,
        },
      });
    }
  }

  // 2 Subtasks under act-exam-web206
  const parentExamAct = activities.get('act-exam-web206');
  const subSpecs = [
    {
      workspaceId: wsSoftware.id,
      stageId: swStages.done.id,
      categoryId: categories.get('Đề thi & Khảo thí').id,
      semesterId: semFall.id,
      parentId: parentExamAct.id,
      name: 'Soạn đề thi mẫu số 01 (React Hooks & State)',
      type: 'task',
      priority: 'high',
      status: 'completed',
      endTime: addDays(now, -1),
      position: 0,
    },
    {
      workspaceId: wsSoftware.id,
      stageId: swStages.doing.id,
      categoryId: categories.get('Đề thi & Khảo thí').id,
      semesterId: semFall.id,
      parentId: parentExamAct.id,
      name: 'Phản biện chéo đáp án & test case tự động',
      type: 'task',
      priority: 'high',
      status: 'in_progress',
      endTime: addHours(now, 12),
      position: 1,
    },
  ];
  for (const sub of subSpecs) {
    await ensureActivity(
      { workspaceId: sub.workspaceId, parentId: sub.parentId, name: sub.name },
      sub,
    );
  }

  // Checklists, Comments (@mention), Replies, Reactions, Links, Feedback, Logs
  const checklistTitle = 'Tiêu chuẩn kiểm duyệt đề thi';
  let checklist = await prisma.activityChecklist.findFirst({
    where: { activityId: parentExamAct.id, name: checklistTitle },
  });
  if (!checklist) {
    checklist = await prisma.activityChecklist.create({
      data: {
        activityId: parentExamAct.id,
        name: checklistTitle,
        items: {
          create: [
            { content: 'Đúng chuẩn đầu ra CLO1 - CLO4', isDone: true },
            { content: 'Có file starter code và hướng dẫn chạy', isDone: true },
            { content: 'Đã chạy kiểm tra bởi giảng viên phản biện', isDone: false },
          ],
        },
      },
    });
  }

  const rootCommentText =
    'Nhờ @anhnv và @tm_web rà soát giúp bộ câu hỏi phần API integration trước 17h hôm nay nhé!';
  let rootComment = await prisma.activityComment.findFirst({
    where: { activityId: parentExamAct.id, content: rootCommentText },
  });
  if (!rootComment) {
    rootComment = await prisma.activityComment.create({
      data: {
        activityId: parentExamAct.id,
        userId: cnbm.id,
        content: rootCommentText,
      },
    });
    await prisma.activityComment.create({
      data: {
        activityId: parentExamAct.id,
        parentCommentId: rootComment.id,
        userId: anhnv.id,
        content: 'Đã nhận thông tin, mình đang kiểm tra lại rubric chấm điểm.',
      },
    });
    await prisma.activityCommentReaction.upsert({
      where: {
        userId_commentId: { userId: tm.id, commentId: rootComment.id },
      },
      update: {},
      create: {
        userId: tm.id,
        commentId: rootComment.id,
        type: 'like',
      },
    });
  }

  const existingLink = await prisma.activityLink.findFirst({
    where: {
      activityId: parentExamAct.id,
      url: 'https://react.dev/reference/react',
    },
  });
  if (!existingLink) {
    await prisma.activityLink.create({
      data: {
        activityId: parentExamAct.id,
        createdBy: cnbm.id,
        title: 'React Official Reference (Tài liệu tham khảo)',
        url: 'https://react.dev/reference/react',
        description: 'Tài liệu tham khảo chuẩn cho đề thi WEB206.',
        siteName: 'react.dev',
      },
    });
  }

  const workshopEvt = activities.get('evt-workshop-ai');
  await prisma.activityFollow.upsert({
    where: { activityId_userId: { activityId: workshopEvt.id, userId: cnbm.id } },
    update: {},
    create: { activityId: workshopEvt.id, userId: cnbm.id },
  });
  await prisma.activityParticipant.upsert({
    where: { activityId_userId: { activityId: workshopEvt.id, userId: linhnt.id } },
    update: {},
    create: {
      activityId: workshopEvt.id,
      userId: linhnt.id,
      role: 'executor',
      status: 'accepted',
    },
  });

  const existingFeedback = await prisma.activityFeedback.findFirst({
    where: { activityId: parentExamAct.id, userId: anhnv.id },
  });
  if (!existingFeedback) {
    await prisma.activityFeedback.create({
      data: {
        activityId: parentExamAct.id,
        userId: anhnv.id,
        content: 'Cấu trúc đề bám sát nội dung thực hành trên lớp, độ khó hợp lý.',
      },
    });
  }

  const studentFeedbacks = [
    {
      email: 'minhnq.b22cn101@stu.ptit.edu.vn',
      fullName: 'Nguyễn Quang Minh',
      studentId: 'B22DCCN101',
      numPhone: '0988111222',
      rating: 5.0,
      comments: 'Nội dung AI workflow rất thực tế và dễ áp dụng vào đồ án.',
    },
    {
      email: 'huongtt.b22cn145@stu.ptit.edu.vn',
      fullName: 'Trần Thu Hương',
      studentId: 'B22DCCN145',
      numPhone: '0988333444',
      rating: 4.5,
      comments: 'Diễn giả demo trực quan, mong bộ môn tổ chức thêm nhiều buổi tương tự.',
    },
    {
      email: 'namvh.b22cn210@stu.ptit.edu.vn',
      fullName: 'Vũ Hoàng Nam',
      studentId: 'B22DCCN210',
      rating: 4.0,
      comments: 'Phần Q&A cuối giờ rất hữu ích cho sinh viên PTIT.',
    },
  ];
  for (const fb of studentFeedbacks) {
    await prisma.eventFeedback.upsert({
      where: {
        activityId_email: { activityId: workshopEvt.id, email: fb.email },
      },
      update: {},
      create: { activityId: workshopEvt.id, ...fb },
    });
  }

  const existingLog = await prisma.activityLog.findFirst({
    where: { activityId: parentExamAct.id, action: 'seed' },
  });
  if (!existingLog) {
    await prisma.activityLog.create({
      data: {
        activityId: parentExamAct.id,
        userId: cnbm.id,
        action: 'seed',
        message: 'Khởi tạo nhiệm vụ trọng tâm ngân hàng đề thi Fall 2026',
      },
    });
  }

  // 7. Document Folders, Files & Documents (Exam Bank)
  const folderExamRoot = await ensureFolder(
    wsSoftware.id,
    'Ngân hàng đề thi Fall 2026',
  );
  const folderWeb = await ensureFolder(
    wsSoftware.id,
    'WEB206 - ReactJS',
    folderExamRoot.id,
  );
  const folderMob = await ensureFolder(
    wsSoftware.id,
    'MOB104 - Agile/Scrum',
    folderExamRoot.id,
  );
  const folderProcess = await ensureFolder(
    wsSoftware.id,
    'Quy trình & Biểu mẫu Bộ môn',
  );

  let sampleFile = await prisma.file.findFirst({
    where: { workspaceId: wsSoftware.id, fileName: 'de-thi-mau-web206-f26.pdf' },
  });
  if (!sampleFile) {
    sampleFile = await prisma.file.create({
      data: {
        workspaceId: wsSoftware.id,
        uploadedBy: cnbm.id,
        url: 'https://res.cloudinary.com/demo/image/upload/sample.pdf',
        originalName: 'De_thi_mau_WEB206_Fall2026.pdf',
        fileName: 'de-thi-mau-web206-f26.pdf',
        mimeType: 'application/pdf',
        size: 245760,
      },
    });
  }

  const docSpecs = [
    {
      folderId: folderWeb.id,
      fileId: sampleFile.id,
      title: 'Đề thi thực hành WEB206 - Mã đề 01',
      description: 'Xây dựng ứng dụng quản lý công việc nhỏ với React Hooks.',
      type: 'FILE',
      status: 'PUBLISHED',
      viewCount: 24,
      downloadCount: 12,
    },
    {
      folderId: folderWeb.id,
      title: 'Đề thi thực hành WEB206 - Mã đề 02 (Next.js App Router)',
      description: 'Tạo trang danh sách + bộ lọc gọi API qua route handler.',
      type: 'LINK',
      status: 'PUBLISHED',
      linkUrl: 'https://nextjs.org/docs/app',
      viewCount: 18,
      downloadCount: 7,
    },
    {
      folderId: folderMob.id,
      title: 'Ngân hàng câu hỏi trắc nghiệm MOB104 - Sprint & Backlog',
      description: '50 câu hỏi trắc nghiệm chuẩn đầu ra Agile/Scrum.',
      type: 'LINK',
      status: 'PUBLISHED',
      linkUrl: 'https://scrumguides.org/scrum-guide.html',
      viewCount: 31,
      downloadCount: 15,
    },
    {
      folderId: folderProcess.id,
      title: 'Hướng dẫn quy trình tổ chức coi thi & nộp điểm PTIT',
      description: 'Quy định dành cho giám thị 1, giám thị 2 và giảng viên bộ môn.',
      type: 'LINK',
      status: 'PUBLISHED',
      linkUrl: 'https://portal.ptit.edu.vn/quy-trinh-coi-thi',
      viewCount: 42,
      downloadCount: 20,
    },
    {
      folderId: folderProcess.id,
      title: 'Dự thảo biểu mẫu đánh giá đồ án tốt nghiệp 2027',
      description: 'Bản nháp đang lấy ý kiến hội đồng chuyên môn.',
      type: 'LINK',
      status: 'DRAFT',
      linkUrl: 'https://portal.ptit.edu.vn/rubric-2027-draft',
      viewCount: 5,
      downloadCount: 0,
    },
  ];

  for (const doc of docSpecs) {
    const existing = await prisma.document.findFirst({
      where: { folderId: doc.folderId, title: doc.title },
    });
    if (!existing) {
      await prisma.document.create({
        data: { ...doc, createdById: cnbm.id, updatedById: cnbm.id },
      });
    }
  }

  // 8. Exam Schedules (tomorrow + upcoming days)
  const tomorrowDate = getCalendarDateInHanoi(addDays(now, 1));
  const dayPlus3Date = getCalendarDateInHanoi(addDays(now, 3));
  const dayPlus5Date = getCalendarDateInHanoi(addDays(now, 5));

  const examSpecs = [
    {
      examDate: tomorrowDate,
      examSession: 1,
      building: 'Nhà A2',
      campus: 'Hà Nội',
      room: 'A2-301',
      subjectCode: 'INT1340',
      sessionCode: 'CA1-INT1340',
      examType: 'Thực hành',
      className: 'D22CQCN01-B',
      lecturer: 'trandieux18',
      department: 'CNTT1',
      examiner1: 'trandieux18',
      examiner2: 'anhnv',
    },
    {
      examDate: tomorrowDate,
      examSession: 2,
      building: 'Nhà A2',
      campus: 'Hà Nội',
      room: 'A2-302',
      subjectCode: 'INT1434',
      sessionCode: 'CA2-INT1434',
      examType: 'Bảo vệ Assignment',
      className: 'D22CQCN02-B',
      lecturer: 'anhnv',
      department: 'CNTT1',
      examiner1: 'anhnv',
      examiner2: 'linhnt',
    },
    {
      examDate: tomorrowDate,
      examSession: 3,
      building: 'Nhà A3',
      campus: 'Hà Nội',
      room: 'A3-405',
      subjectCode: 'INT1358',
      sessionCode: 'CA3-INT1358',
      examType: 'Trắc nghiệm',
      className: 'D22CQCN03-B',
      lecturer: 'linhnt',
      department: 'CNTT1',
      examiner1: 'linhnt',
      examiner2: 'ducpm',
    },
    {
      examDate: tomorrowDate,
      examSession: 4,
      building: 'Nhà A3',
      campus: 'Hà Nội',
      room: 'A3-204',
      subjectCode: 'INT1341',
      sessionCode: 'CA4-INT1341',
      examType: 'Thực hành',
      className: 'D22CQCN04-B',
      lecturer: 'ducpm',
      department: 'CNTT1',
      examiner1: 'ducpm',
      examiner2: 'tm_web',
    },
    {
      examDate: dayPlus3Date,
      examSession: 1,
      building: 'Nhà A2',
      campus: 'Hà Nội',
      room: 'A2-401',
      subjectCode: 'INT1414',
      sessionCode: 'CA1-INT1414',
      examType: 'Thực hành',
      className: 'D22CQCN05-B',
      lecturer: 'tm_web',
      department: 'CNTT1',
      examiner1: 'tm_web',
      examiner2: 'anhnv',
    },
    {
      examDate: dayPlus5Date,
      examSession: 2,
      building: 'Nhà A2',
      campus: 'Hà Nội',
      room: 'A2-202',
      subjectCode: 'DATN',
      sessionCode: 'CA2-DATN',
      examType: 'Hội đồng tốt nghiệp',
      className: 'D22CQCN-TN',
      lecturer: 'cnbm_cntt',
      department: 'CNTT1',
      examiner1: 'trandieux18',
      examiner2: 'cnbm_cntt',
    },
  ];

  for (const ex of examSpecs) {
    const existing = await prisma.examSchedule.findFirst({
      where: {
        examDate: ex.examDate,
        examSession: ex.examSession,
        room: ex.room,
        subjectCode: ex.subjectCode,
      },
    });
    if (!existing) {
      await prisma.examSchedule.create({ data: ex });
    }
  }

  // 9. Notifications & Notification Preferences
  const prefTypes = [
    'task_assigned',
    'task_comment',
    'task_due',
    'workspace_member',
    'weekly_newsletter',
    'security',
  ];
  for (const uid of [cnbm.id, anhnv.id, tm.id]) {
    for (const type of prefTypes) {
      await prisma.notificationPreference.upsert({
        where: { userId_type: { userId: uid, type } },
        update: {},
        create: { userId: uid, type, enabled: true },
      });
    }
  }

  const notifSpecs = [
    {
      userId: cnbm.id,
      senderId: anhnv.id,
      title: 'Nguyễn Văn Anh đã nhắc đến bạn trong đề thi WEB206',
      message: 'Mình đã cập nhật rubric chấm điểm phần React Hooks, nhờ bạn kiểm tra lại.',
      type: 'task_mention',
      data: { activityId: parentExamAct.id, workspaceId: wsSoftware.id },
      isRead: false,
    },
    {
      userId: cnbm.id,
      senderId: ducpm.id,
      title: 'Có 1 yêu cầu tham gia workspace đang chờ duyệt',
      message: 'Phạm Minh Đức đã gửi yêu cầu tham gia workspace Sự kiện & Học thuật CNTT PTIT.',
      type: 'workspace_member',
      data: { workspaceId: wsEvents.id },
      isRead: false,
    },
    {
      userId: cnbm.id,
      title: 'Nhắc hạn chót: Chốt danh sách đồ án tốt nghiệp đợt cuối Fall 2026',
      message: 'Công việc sẽ đến hạn trong vài giờ tới. Vui lòng rà soát tiến độ.',
      type: 'task_due_soon',
      data: {
        activityId: activities.get('act-today-check').id,
        workspaceId: wsSoftware.id,
      },
      isRead: false,
    },
    {
      userId: cnbm.id,
      title: 'Khởi tạo thành công học kỳ Fall 2026',
      message: 'Học kỳ Fall 2026 đang ở trạng thái Ongoing với Block 1 và Block 2.',
      type: 'system',
      isRead: true,
      readAt: addHours(now, -5),
    },
    {
      userId: anhnv.id,
      senderId: cnbm.id,
      title: 'Bạn được giao công việc: Biên soạn & phản biện ngân hàng đề thi WEB206',
      message: 'Hạn hoàn thành trong 14 giờ tới.',
      type: 'task_assigned',
      data: { activityId: parentExamAct.id, workspaceId: wsSoftware.id },
      isRead: false,
    },
  ];

  for (const n of notifSpecs) {
    const existing = await prisma.notification.findFirst({
      where: { userId: n.userId, title: n.title },
    });
    if (!existing) {
      await prisma.notification.create({ data: n });
    }
  }

  const summary = {
    tenants: await prisma.tenant.count(),
    users: await prisma.user.count(),
    semesters: await prisma.semester.count(),
    workspaces: await prisma.workspace.count(),
    stages: await prisma.stage.count(),
    categories: await prisma.activityCategory.count(),
    activities: await prisma.activity.count(),
    documents: await prisma.document.count(),
    examSchedules: await prisma.examSchedule.count(),
    notifications: await prisma.notification.count(),
  };

  console.log('Seed completed! Current table counts:', JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
