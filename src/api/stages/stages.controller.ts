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
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { StagesService } from './stages.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { ReorderStagesDto } from './dto/reorder-stages.dto';

@ApiTags('Stages')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('stages')
export class StagesController {
  constructor(private readonly stagesService: StagesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các stage (cột quy trình) theo workspaceId' })
  @ApiQuery({ name: 'workspaceId', required: true, description: 'ID của workspace' })
  findAll(
    @Query('workspaceId') workspaceId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.stagesService.findAll(workspaceId, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết một stage theo ID' })
  findOne(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.stagesService.findOne(id, userId);
  }

  @Post()
  @ApiOperation({ summary: 'Thêm mới stage vào workspace' })
  create(@Body() dto: CreateStageDto, @CurrentUser('id') userId: string) {
    return this.stagesService.create(dto, userId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật thông tin stage (tiêu đề, màu sắc, vị trí)' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStageDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.stagesService.update(id, dto, userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa stage (tự động chuyển task còn lại sang stage khác)' })
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.stagesService.remove(id, userId);
  }

  @Post('reorder')
  @ApiOperation({ summary: 'Cập nhật lại thứ tự các stage khi kéo thả' })
  reorder(@Body() dto: ReorderStagesDto, @CurrentUser('id') userId: string) {
    return this.stagesService.reorder(dto, userId);
  }
}
