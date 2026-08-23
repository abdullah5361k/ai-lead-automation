import { Module, type MiddlewareConsumer, type NestModule, Global } from '@nestjs/common';

import { requestObservabilityMiddleware } from '../http/request-observability';
import { requestCorrelationMiddleware } from '../http/request-correlation';
import { N8nServiceAuthGuard } from './n8n-service-auth.guard';

@Global()
@Module({
  providers: [N8nServiceAuthGuard],
  exports: [N8nServiceAuthGuard],
})
export class ServiceAuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestCorrelationMiddleware, requestObservabilityMiddleware).forRoutes('*');
  }
}
