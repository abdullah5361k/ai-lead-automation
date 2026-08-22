import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details: unknown[];
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      const details = this.getDetails(exceptionResponse);
      const message =
        status === HttpStatus.BAD_REQUEST
          ? 'The request contains invalid fields.'
          : this.getMessage(exceptionResponse);

      response.status(status).json({
        error: {
          code:
            status === HttpStatus.BAD_REQUEST || status === HttpStatus.PAYLOAD_TOO_LARGE
              ? 'VALIDATION_ERROR'
              : 'INTERNAL_ERROR',
          message,
          details,
        },
      } satisfies ErrorResponse);
      return;
    }

    const parserException = exception as { type?: string; status?: number };
    if (parserException.type === 'entity.parse.failed') {
      response.status(HttpStatus.BAD_REQUEST).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'The request contains invalid fields.',
          details: [],
        },
      } satisfies ErrorResponse);
      return;
    }

    if (parserException.type === 'entity.too.large') {
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body exceeds the allowed size.',
          details: [],
        },
      } satisfies ErrorResponse);
      return;
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An internal error occurred.',
        details: [],
      },
    } satisfies ErrorResponse);
  }

  private getDetails(exceptionResponse: string | object): unknown[] {
    if (typeof exceptionResponse !== 'object' || exceptionResponse === null) {
      return [];
    }

    const details = (exceptionResponse as { message?: unknown }).message;
    return Array.isArray(details) ? details : [];
  }

  private getMessage(exceptionResponse: string | object): string {
    if (typeof exceptionResponse === 'string') {
      return exceptionResponse;
    }

    const message = (exceptionResponse as { message?: unknown }).message;
    return typeof message === 'string' ? message : 'An internal error occurred.';
  }
}
