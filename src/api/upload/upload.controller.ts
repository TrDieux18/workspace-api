import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UploadedBinaryFile } from '@/cloudinary/cloudinary.service';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { JwtAuthGuard } from '@/guards/jwt-auth.guard';
import { FilesService } from '@/api/files/files.service';

@ApiTags('Upload')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('upload')
export class UploadController {
  constructor(private readonly filesService: FilesService) {}

  @Post('file')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        workspaceId: { type: 'string' },
        folder: { type: 'string' },
      },
    },
  })
  @ApiOperation({ summary: 'Upload 1 file lên Cloudinary' })
  async uploadFile(
    @UploadedFile() file: UploadedBinaryFile | undefined,
    @CurrentUser('id') userId: string,
    @Body('workspaceId') workspaceId?: string,
    @Body('folder') folder?: string,
  ) {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file để tải lên');
    }

    const saved = await this.filesService.uploadAndSave(file, userId, {
      workspaceId: workspaceId || undefined,
      folder: folder || undefined,
    });

    return {
      file: saved,
      url: saved.url,
      status: 'done',
    };
  }

  @Post('multi')
  @UseInterceptors(FilesInterceptor('files', 10))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
        workspaceId: { type: 'string' },
        folder: { type: 'string' },
      },
    },
  })
  @ApiOperation({ summary: 'Upload nhiều file lên Cloudinary' })
  async uploadMulti(
    @UploadedFiles() files: UploadedBinaryFile[] | undefined,
    @CurrentUser('id') userId: string,
    @Body('workspaceId') workspaceId?: string,
    @Body('folder') folder?: string,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất 1 file để tải lên');
    }

    const savedList = await Promise.all(
      files.map((f) =>
        this.filesService.uploadAndSave(f, userId, {
          workspaceId: workspaceId || undefined,
          folder: folder || undefined,
        }),
      ),
    );

    return savedList.map((saved) => ({
      file: saved,
      url: saved.url,
      status: 'done',
    }));
  }
}
