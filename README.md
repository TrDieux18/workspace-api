# API Gateway

Backend API thế hệ mới cho hệ thống quản lý công việc, hoạt động, học kỳ, lịch thi và tài liệu, xây dựng trên **NestJS 12**, **Prisma 6**, **PostgreSQL** và **Scalar OpenAPI**.

## Công nghệ sử dụng

- **Framework**: NestJS 12 (`@nestjs/platform-express`, TypeScript)
- **ORM & Database**: Prisma 6 + PostgreSQL (23 domain models tại `prisma/schema.prisma`)
- **Xác thực & Phân quyền**: Passport JWT (`JwtAuthGuard`), Argon2 (`argon2`), RBAC (`RolesGuard` + `@Roles()`), `WorkspaceAccessService`
- **Lưu trữ, Cache & Email**: Cloudinary (`CloudinaryModule`), Valkey/Redis (`CacheModule` với `ioredis` cho cache đọc, thu hồi JWT logout và đồng bộ SSE Pub/Sub), Resend HTTP API (`MailModule`), `@nestjs/schedule` (`BackgroundModule`)
- **Tài liệu API**: Swagger / Scalar OpenAPI (`/api-docs`, spec JSON tại `/api-docs-json`)
- **Xử lý dữ liệu & Bảo mật**: `class-validator`, `class-transformer`, `helmet`, `compression`, `express-rate-limit`, `xlsx`
- **Kiểm thử & Lint**: Vitest (unit + E2E), Supertest, Oxlint (`oxlint --type-aware`), Prettier

## Kiến trúc & Module đã triển khai

Tiền tố API mặc định: `/api/v1` (riêng `/api/health` là version-neutral, `/api-docs` & `/api-docs-json` phục vụ tài liệu OpenAPI).

| Module | Endpoints chính | Mô tả |
|---|---|---|
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/me`, `PATCH /auth/profile`, `PATCH /auth/change-password` | Xác thực Email/Password + JWT, gửi email chào mừng & khôi phục mật khẩu qua Resend, cập nhật hồ sơ cá nhân |
| **Users** | `GET /users`, `GET /users/all`, `POST /users`, `GET/PATCH/DELETE /users/:id`, `PATCH /users/:id/toggle-active`, `POST /users/import`, `GET /users/export` | Quản lý người dùng theo phân cấp role (`SUPERADMIN > CNBM > TM > GV`), tự khởi tạo workspace cá nhân, Import/Export Excel |
| **Semesters** | `GET /semesters`, `GET /semesters/active`, `GET/POST/PATCH/DELETE /semesters/:id`, `POST /semesters/:id/blocks`, `DELETE /semesters/:id/blocks/:blockId` | Quản lý học kỳ, kiểm tra trùng thời gian, đảm bảo tối đa 1 học kỳ `Ongoing`, quản lý Block |
| **Workspaces** | `GET/POST /workspaces`, `GET/PATCH/DELETE /workspaces/:id`, `invite`, `invitations`, `verify-invite/:token`, `request-join`, `join-requests`, `members/:userId/role`, `transfer-ownership`, `leave`, `avatar`, `view-settings` | Quản lý không gian làm việc, lời mời token HMAC, yêu cầu tham gia, phân quyền thành viên |
| **Stages** | `GET/POST/PATCH/DELETE /stages`, `POST /stages/reorder` | Quản lý các cột quy trình Kanban |
| **Activities** | `GET/POST/PATCH/DELETE /activities`, `filter`, `move`, `category`, `sub-activities`, `progress`, `assignees`, `participants`, `follows`, `comments/replies/reactions`, `links` (metadata preview), `files`, `feedback`, `event-feedback` (public), `logs` | Toàn bộ nghiệp vụ Task/Event, cộng tác nhóm, phản hồi sự kiện và nhật ký thay đổi |
| **Upload & Files** | `POST /upload/file`, `POST /upload/multi`, `GET /files`, `GET /files/user/:userId`, `DELETE /files/:id` | Upload Cloudinary qua memory stream & quản lý metadata file |
| **Documents & Exam Bank** | `GET/POST/PATCH/DELETE /documents/folders`, `folders/:id/random`, `documents`, `documents/public/:id`, `:id/download`, `history` | Cây thư mục lồng nhau, ngân hàng đề thi ngẫu nhiên, chia sẻ công khai và thống kê tải xuống |
| **Notifications** | `GET /notifications`, `Sse /notifications/stream`, `preferences`, `read`, `read-all`, `clear-all`, `reminder`, `DELETE /notifications/:id` | Thông báo trong ứng dụng, đẩy thời gian thực (SSE), `@mention` & gửi email qua Resend theo cấu hình cá nhân |
| **Exam Schedules** | `GET /exam-schedules`, `GET /exam-schedules/template`, `POST /exam-schedules`, `import`, `import-url`, `DELETE /exam-schedules/:id` | Quản lý lịch thi và import Excel/URL |
| **Tenants** | `GET/POST/PATCH/DELETE /tenants`, `PATCH /tenants/:id/toggle-status` | Quản lý đơn vị / cơ sở (`SUPERADMIN`) theo mô hình shared-schema tenancy |
| **Background Cron Jobs** | `GET /cron-jobs`, `POST /cron-jobs/:name/run`, `PATCH /cron-jobs/:name/toggle` | 5 tác vụ định kỳ (`task-deadlines`, `semester-status-sync`, `exam-schedule-reminder`, `weekly-digest`, `notification-cleanup`) |
| **Health** | `GET /api/health`, `GET /api/health/ready` | Kiểm tra trạng thái sống & kết nối database |

### Hạ tầng dùng chung
- `CommonModule` (`src/common/workspace-access.service.ts`): Kiểm tra quyền truy cập/admin/owner workspace tập trung.
- `RolesGuard` + `@Roles(...)`: Phân quyền hệ thống theo `UserRole`.
- `GlobalExceptionFilter`: Chuẩn hóa JSON lỗi HTTP và map mã lỗi Prisma (`P2002`, `P2025`, `P2003`).

## Hướng dẫn cài đặt & chạy local

### Yêu cầu
- Node.js `>= 20` (khuyến nghị `24.x`)
- Yarn `1.22+`
- PostgreSQL

### Các bước thiết lập

1. **Cài đặt dependencies**:
   ```bash
   yarn install
   ```

2. **Cấu hình biến môi trường**:
   Sao chép `.env.example` thành `.env` và điền thông tin kết nối PostgreSQL cùng secret keys:
   ```bash
   cp .env.example .env
   ```
   Các biến quan trọng trong `.env` (tham khảo `.env.example`):
   - `APP_PORT=3000`, `API_PREFIX=api`, `APP_CORS_ORIGIN=http://localhost:3002,http://localhost:3000`
   - `DATABASE_URL`
   - `AUTH_JWT_SECRET`, `AUTH_JWT_TOKEN_EXPIRES_IN`, `AUTH_REFRESH_SECRET`, `AUTH_REFRESH_TOKEN_EXPIRES_IN`
   - `CLOUDINARY_URL`, `RESEND_API_KEY`, `RESEND_FROM`, `FRONTEND_URL`
   - `REDIS_URL`, `CACHE_DEFAULT_TTL_SECONDS` (Valkey / Redis cache, JWT logout blacklist & SSE Pub/Sub)
   - `CRON_ENABLED=true`, `CRON_TIMEZONE=Asia/Ho_Chi_Minh`

3. **Sinh Prisma Client**:
   ```bash
   npx prisma generate
   ```

4. **Khởi chạy server**:
   ```bash
   # Development (watch mode)
   yarn dev

   # Production
   yarn build
   yarn start:prod
   ```
   - API Base URL: `http://localhost:3000/api/v1`
   - Scalar API Docs: `http://localhost:3000/api-docs`
   - OpenAPI Spec JSON: `http://localhost:3000/api-docs-json`

## Scripts

```bash
yarn dev        # Chạy dev mode (watch)
yarn build      # Build NestJS
yarn lint       # Kiểm tra bằng oxlint --type-aware
yarn test       # Chạy unit tests bằng Vitest
yarn test:cov   # Chạy test kèm coverage
yarn test:e2e   # Chạy kiểm thử tích hợp & kiểm tra hợp đồng OpenAPI (Supertest + Vitest)
yarn format     # Format code bằng Prettier
```

## Lộ trình phát triển

- [x] **Phase 1**: Hạ tầng dùng chung (`WorkspaceAccessService`, `RolesGuard`, `GlobalExceptionFilter`), `auth/logout`, `auth/profile`, `auth/change-password`
- [x] **Phase 2**: `UsersModule` (RBAC, Import/Export Excel) & `SemestersModule` (CRUD, Blocks, validation)
- [x] **Phase 3**: `UploadModule` (Cloudinary), `FilesModule`, nâng cấp `DocumentsModule` (Exam Bank, download, history)
- [x] **Phase 4**: Mở rộng `WorkspacesModule` (invitations, join requests, transfer ownership) & `ActivitiesModule` (subtasks, links, files, feedback, logs)
- [x] **Phase 5**: `Notifications` nâng cao (Resend email + preferences), Cron `@nestjs/schedule`, `ExamSchedulesModule`, `TenantsModule`
- [x] **Phase 6**: Kiểm thử tích hợp, đối chiếu hợp đồng OpenAPI `/api-docs-json`, hoàn thiện session auto-refresh & kiểm tra đồng bộ PostgreSQL
- [x] **Mở rộng Auth & Realtime**: Quên/đặt lại mật khẩu + welcome email (Resend), luồng SSE `/notifications/stream` và `@mention` thành viên trong bình luận
- [ ] **Định hướng tiếp theo**: Xem [ROADMAP_BACKLOG.md](../ROADMAP_BACKLOG.md)
