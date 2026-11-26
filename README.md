# CRM API Gateway

Backend API thế hệ mới cho hệ thống quản lý công việc, hoạt động và tài liệu, xây dựng trên **NestJS 12**, **Prisma 6**, **PostgreSQL** và **Scalar OpenAPI**.

## Công nghệ sử dụng

- **Framework**: NestJS 12 (`@nestjs/platform-express`, TypeScript)
- **ORM & Database**: Prisma 6 + PostgreSQL (23 domain models tại `prisma/schema.prisma`)
- **Xác thực & Phân quyền**: Passport JWT (`JwtAuthGuard`), Argon2 (`argon2`), RBAC (`RolesGuard` + `@Roles()`), `WorkspaceAccessService`
- **Tài liệu API**: Swagger / Scalar OpenAPI (`/api-docs`)
- **Xử lý dữ liệu & Bảo mật**: `class-validator`, `class-transformer`, `helmet`, `compression`, `express-rate-limit`, `xlsx`
- **Kiểm thử & Lint**: Vitest, Supertest, Oxlint (`oxlint --type-aware`), Prettier

## Kiến trúc & Module đã triển khai

Tiền tố API mặc định: `/api/v1` (riêng `/api/health` là version-neutral).

| Module | Endpoints chính | Mô tả |
|---|---|---|
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/profile`, `PATCH /auth/change-password` | Xác thực Email/Password + JWT, cập nhật hồ sơ cá nhân & đổi mật khẩu |
| **Users** | `GET /users`, `GET /users/all`, `POST /users`, `GET/PATCH/DELETE /users/:id`, `PATCH /users/:id/toggle-active`, `POST /users/import`, `GET /users/export` | Quản lý người dùng theo phân cấp role (`SUPERADMIN > CNBM > TM > GV`), tự khởi tạo workspace cá nhân, Import/Export Excel |
| **Semesters** | `GET /semesters`, `GET /semesters/active`, `GET/POST/PATCH/DELETE /semesters/:id`, `POST /semesters/:id/blocks`, `DELETE /semesters/:id/blocks/:blockId` | Quản lý học kỳ, kiểm tra trùng thời gian, đảm bảo tối đa 1 học kỳ `Ongoing`, quản lý Block |
| **Workspaces** | `GET/POST /workspaces`, `GET/PATCH/DELETE /workspaces/:id`, `GET/POST/DELETE /workspaces/:id/members`, `PATCH /workspaces/:id/view-settings` | Quản lý không gian làm việc, thành viên và cấu hình hiển thị |
| **Stages** | `GET/POST/PATCH/DELETE /stages`, `POST /stages/reorder` | Quản lý các cột quy trình Kanban |
| **Activities** | `GET/POST/PATCH/DELETE /activities`, `PATCH /activities/:id/move`, checklists, checklist items, comments | Quản lý công việc, di chuyển cột, checklist và bình luận |
| **Documents** | `GET/POST/DELETE /documents/folders`, `GET/POST/PATCH/DELETE /documents` | Quản lý thư mục và tài liệu |
| **Notifications** | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` | Danh sách thông báo, đánh dấu đã đọc và xóa mềm |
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
   Các biến quan trọng trong `.env`:
   - `APP_PORT=3000`, `API_PREFIX=api`, `APP_CORS_ORIGIN=http://localhost:3002,http://localhost:3000`
   - `DATABASE_URL="postgresql://user:password@localhost:5432/db_name?schema=public"`
   - `AUTH_JWT_SECRET`, `AUTH_JWT_TOKEN_EXPIRES_IN`, `AUTH_REFRESH_SECRET`, `AUTH_REFRESH_TOKEN_EXPIRES_IN`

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

## Scripts

```bash
yarn dev        # Chạy dev mode (watch)
yarn build      # Build NestJS
yarn lint       # Kiểm tra bằng oxlint --type-aware
yarn test       # Chạy unit tests bằng Vitest
yarn test:cov   # Chạy test kèm coverage
yarn test:e2e   # Chạy E2E tests
yarn format     # Format code bằng Prettier
```

## Lộ trình phát triển

- [x] **Phase 1**: Hạ tầng dùng chung (`WorkspaceAccessService`, `RolesGuard`, `GlobalExceptionFilter`), `auth/logout`, `auth/profile`, `auth/change-password`
- [x] **Phase 2**: `UsersModule` (RBAC, Import/Export Excel) & `SemestersModule` (CRUD, Blocks, validation)
- [ ] **Phase 3**: `UploadModule` (Cloudinary), `FilesModule`, nâng cấp `DocumentsModule` (Exam Bank, download, history)
- [ ] **Phase 4**: Mở rộng `WorkspacesModule` (invitations, join requests, transfer ownership) & `ActivitiesModule` (subtasks, links, files, feedback, logs)
- [ ] **Phase 5**: `Notifications` nâng cao, Cron `@nestjs/schedule`, `ExamSchedulesModule`, `TenantsModule`
- [ ] **Phase 6**: Kiểm thử tích hợp toàn phần & tối ưu vận hành
