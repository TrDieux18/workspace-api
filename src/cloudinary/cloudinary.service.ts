import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiOptions, type UploadApiResponse } from 'cloudinary';
import { Readable } from 'node:stream';

export interface UploadedBinaryFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  resourceType: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
}

@Injectable()
export class CloudinaryService implements OnModuleInit {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const cloudinaryUrl =
      this.configService.get<string>('CLOUDINARY_URL') || process.env.CLOUDINARY_URL;

    if (cloudinaryUrl) {
      const parsed = new URL(cloudinaryUrl);
      cloudinary.config({
        cloud_name: parsed.hostname,
        api_key: decodeURIComponent(parsed.username),
        api_secret: decodeURIComponent(parsed.password),
        secure: true,
      });
      this.logger.log(`Cloudinary configured for cloud "${parsed.hostname}"`);
      return;
    }

    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.configService.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET');

    if (cloudName && apiKey && apiSecret) {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
      });
      this.logger.log(`Cloudinary configured for cloud "${cloudName}"`);
    } else {
      this.logger.warn('Cloudinary credentials are not configured');
    }
  }

  async uploadFile(
    file: UploadedBinaryFile,
    options: {
      folder?: string;
      publicId?: string;
      resourceType?: 'auto' | 'image' | 'video' | 'raw';
    } = {},
  ): Promise<CloudinaryUploadResult> {
    const uploadOptions: UploadApiOptions = {
      folder: options.folder || 'ptit-uploads',
      resource_type: options.resourceType || 'auto',
      ...(options.publicId && { public_id: options.publicId }),
    };

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        uploadOptions,
        (error, uploaded) => {
          if (error || !uploaded) {
            return reject(
              error instanceof Error
                ? error
                : new Error(error?.message || 'Cloudinary upload failed'),
            );
          }
          resolve(uploaded);
        },
      );

      Readable.from(file.buffer).pipe(stream);
    });

    return {
      url: result.secure_url,
      publicId: result.public_id,
      resourceType: result.resource_type,
      format: result.format,
      bytes: result.bytes,
      width: result.width,
      height: result.height,
    };
  }

  async deleteFile(
    publicId: string,
    resourceType: 'image' | 'video' | 'raw' = 'image',
  ): Promise<unknown> {
    return cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
    });
  }
}
