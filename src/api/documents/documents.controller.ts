import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { DocumentsService } from './documents.service';
import {
  CreateDocumentDto,
  CreateFolderDto,
  QueryDocumentDto,
  UpdateDocumentDto,
} from './dto/document.dto';

@ApiTags('Documents (ClickUp Docs)')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  // --- Folders ---
  @Get('folders')
  @ApiOperation({ summary: 'Lấy danh sách thư mục tài liệu trong workspace' })
  findFolders(
    @Query('workspaceId') workspaceId: string,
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

  @Delete('folders/:id')
  @ApiOperation({ summary: 'Xóa thư mục tài liệu' })
  removeFolder(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.documentsService.removeFolder(id, userId);
  }

  // --- Documents ---
  @Get()
  @ApiOperation({ summary: 'Lấy danh sách tài liệu / ghi chú' })
  findAll(@Query() query: QueryDocumentDto, @CurrentUser('id') userId: string) {
    return this.documentsService.findAll(query, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết tài liệu theo ID' })
  findOne(@Param('id') id: string, @CurrentUser('id') userId: string) {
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
    @Param('id') id: string,
    @Body() dto: UpdateDocumentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.update(id, dto, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa tài liệu' })
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.documentsService.remove(id, userId);
  }
}
