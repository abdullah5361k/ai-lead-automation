import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';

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
    const httpContext = host.switchToHttp();
    const response = httpContext.getResponse<Response>();
    const request = httpContext.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      const details = this.getDetails(exceptionResponse);
      const explicitCode = this.getCode(exceptionResponse);
      const message =
        status === HttpStatus.BAD_REQUEST && !explicitCode
          ? 'The request contains invalid fields.'
          : this.getMessage(exceptionResponse);

      response.status(status).json({
        error: {
          code: explicitCode ?? this.getDefaultCode(status, request.path),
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
          code: this.getDefaultCode(HttpStatus.BAD_REQUEST, request.path),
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

  private getCode(exceptionResponse: string | object): string | undefined {
    if (typeof exceptionResponse !== 'object' || exceptionResponse === null) {
      return undefined;
    }

    const code = (exceptionResponse as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }

  private getDefaultCode(status: number, requestPath?: string): string {
    if (
      status === HttpStatus.BAD_REQUEST &&
      requestPath?.startsWith('/internal/workflows/') &&
      (requestPath.endsWith('/result') || requestPath.endsWith('/failure'))
    ) {
      return 'INVALID_WORKFLOW_RESULT';
    }
    if (status === HttpStatus.BAD_REQUEST || status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return 'VALIDATION_ERROR';
    }
    if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHORIZED';
    if (status === HttpStatus.FORBIDDEN) return 'FORBIDDEN';
    if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
    if (status === HttpStatus.CONFLICT) return 'CONFLICT';
    if (status === HttpStatus.TOO_MANY_REQUESTS) return 'RATE_LIMIT_EXCEEDED';
    return 'INTERNAL_ERROR';
  }

  private getMessage(exceptionResponse: string | object): string {
    if (typeof exceptionResponse === 'string') {
      return exceptionResponse;
    }

    const message = (exceptionResponse as { message?: unknown }).message;
    return typeof message === 'string' ? message : 'An internal error occurred.';
  }
}
