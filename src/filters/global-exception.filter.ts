import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

const PRISMA_ERROR_MAP: Record<string, { status: HttpStatus; message: string; error: string }> = {
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'Dữ liệu đã tồn tại',
    error: 'Conflict',
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    message: 'Không tìm thấy dữ liệu',
    error: 'Not Found',
  },
  P2003: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Tham chiếu dữ liệu không hợp lệ',
    error: 'Bad Request',
  },
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Lỗi hệ thống';
    let error = 'Internal Server Error';
    let errors: unknown;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        error = exception.name;
      } else if (res && typeof res === 'object') {
        const body = res as Record<string, unknown>;
        if (typeof body.message === 'string' || Array.isArray(body.message)) {
          message = body.message as string | string[];
        } else {
          message = exception.message;
        }
        error = typeof body.error === 'string' ? body.error : exception.name;
        if (body.errors !== undefined) {
          errors = body.errors;
        } else if (Array.isArray(body.message)) {
          // pt: preserve ValidationPipe details in `errors` for FE consumers
          errors = body.message;
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = PRISMA_ERROR_MAP[exception.code];
      if (mapped) {
        statusCode = mapped.status;
        message = mapped.message;
        error = mapped.error;
      } else {
        this.logger.error(`Unhandled Prisma error ${exception.code}: ${exception.message}`);
      }
    } else {
      const errMsg = exception instanceof Error ? exception.message : String(exception);
      const errStack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(`Unhandled exception: ${errMsg}`, errStack);
    }

    response.status(statusCode).json({
      statusCode,
      message,
      error,
      ...(errors !== undefined && { errors }),
      timestamp: new Date().toISOString(),
      path: request?.url ?? '',
    });
  }
}
