import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { Public } from '@/decorators/public.decorator';
import { DocumentsService } from './documents.service';
import {
  CreateDocumentDto,
  CreateFolderDto,
  QueryDocumentDto,
  UpdateDocumentDto,
  UpdateFolderDto,
} from './dto/document.dto';

@ApiTags('Documents (ClickUp Docs & Exam Bank)')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  // --- Public Exam Viewer ---
  @Public()
  @Get('public/:id')
  @ApiOperation({ summary: 'Lấy thông tin đề thi/tài liệu công khai (không cần đăng nhập)' })
  getPublicDocument(@Param('id', ParseUUIDPipe) id: string) {
    return this.documentsService.getPublicDocument(id);
  }

  // --- Folders ---
  @Get('folders')
  @ApiOperation({ summary: 'Lấy danh sách thư mục tài liệu trong workspace' })
  findFolders(
    @Query('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.findFolders(workspaceId, userId);
  }

  @Post('folders')
  @ApiOperation({ summary: 'Tạo thư mục tài liệu mới' })
  createFolder(
    @Body() dto: CreateFolderDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.createFolder(dto, userId);
  }

  @Get('folders/:folderId/random')
  @ApiOperation({ summary: 'Lấy ngẫu nhiên 1 đề thi/tài liệu file trong thư mục' })
  getRandomDocument(
    @Param('folderId', ParseUUIDPipe) folderId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.getRandomDocument(folderId, userId);
  }

  @Get('folders/:folderId/history')
  @ApiOperation({ summary: 'Lịch sử lấy đề ngẫu nhiên của thư mục' })
  getFolderHistory(
    @Param('folderId', ParseUUIDPipe) folderId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.getFolderHistory(folderId, userId);
  }

  @Get('folders/:id')
  @ApiOperation({ summary: 'Chi tiết thư mục kèm danh sách tài liệu' })
  findOneFolder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.findOneFolder(id, userId);
  }

  @Patch('folders/:id')
  @ApiOperation({ summary: 'Cập nhật tên hoặc thư mục cha' })
  updateFolder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFolderDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.updateFolder(id, dto, userId);
  }

  @Delete('folders/:id')
  @ApiOperation({ summary: 'Xóa thư mục tài liệu' })
  removeFolder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.removeFolder(id, userId);
  }

  @Get('history/all')
  @ApiOperation({ summary: 'Lịch sử lấy đề ngẫu nhiên toàn workspace' })
  getAllHistory(
    @Query('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.getAllHistory(workspaceId, userId);
  }

  // --- Documents ---
  @Get()
  @ApiOperation({ summary: 'Lấy danh sách tài liệu / ghi chú' })
  findAll(@Query() query: QueryDocumentDto, @CurrentUser('id') userId: string) {
    return this.documentsService.findAll(query, userId);
  }

  @Get(':id/download')
  @ApiOperation({ summary: 'Tải tài liệu và tăng downloadCount' })
  download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.download(id, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết tài liệu theo ID' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.findOne(id, userId);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo tài liệu / ghi chú mới' })
  create(@Body() dto: CreateDocumentDto, @CurrentUser('id') userId: string) {
    return this.documentsService.create(dto, userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật tài liệu' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDocumentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.update(id, dto, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa tài liệu' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.remove(id, userId);
  }
}
