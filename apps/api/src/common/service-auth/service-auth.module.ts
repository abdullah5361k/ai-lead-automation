import { Global, Module } from '@nestjs/common';

import { N8nServiceAuthGuard } from './n8n-service-auth.guard';

@Global()
@Module({
  providers: [N8nServiceAuthGuard],
  exports: [N8nServiceAuthGuard],
})
export class ServiceAuthModule {}
