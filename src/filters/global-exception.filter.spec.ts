import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from './global-exception.filter';

describe('GlobalExceptionFilter', () => {
  const createHost = () => {
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/api/v1/test' }),
      }),
    } as unknown as ArgumentsHost;
    return { host, status, json };
  };

  it('preserves HttpException status and validation array', () => {
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createHost();
    filter.catch(
      new HttpException({ message: ['email invalid'], error: 'Unprocessable Entity' }, 422),
      host,
    );

    expect(status).toHaveBeenCalledWith(422);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 422,
        message: ['email invalid'],
        errors: ['email invalid'],
        path: '/api/v1/test',
      }),
    );
  });

  it('maps Prisma P2002 to 409 Conflict and P2025 to 404 Not Found', () => {
    const filter = new GlobalExceptionFilter();

    const conflict = createHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.0.0',
      }),
      conflict.host,
    );
    expect(conflict.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);

    const notFound = createHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.0.0',
      }),
      notFound.host,
    );
    expect(notFound.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
  });

  it('maps unknown errors to 500 Internal Server Error', () => {
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createHost();
    filter.catch(new Error('Boom'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: 'Lỗi hệ thống',
      }),
    );
  });
});
