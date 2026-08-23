import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';

import { HealthModule } from './health/health.module';
import { LeadsModule } from './leads/leads.module';
import { PrismaModule } from './prisma/prisma.module';
import { ServiceAuthModule } from './common/service-auth/service-auth.module';
import { QualificationModule } from './qualification/qualification.module';
import { WorkflowsModule } from './workflows/workflows.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`.env.${process.env.NODE_ENV ?? 'development'}`, '.env'],
      validationSchema: Joi.object({
        NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
        PORT: Joi.number().port().default(3001),
        DATABASE_URL: Joi.string().uri().required(),
        TEST_DATABASE_URL: Joi.string().uri().optional(),
        ALLOWED_ORIGIN: Joi.string()
          .uri({ scheme: ['http', 'https'] })
          .required(),
        OPENAI_QUALIFICATION_MODEL: Joi.string().min(1).required(),
        LEAD_QUALIFICATION_PROMPT_VERSION: Joi.string().min(1).required(),
        OPENAI_FOLLOW_UP_MODEL: Joi.string().min(1).required(),
        LEAD_FOLLOW_UP_PROMPT_VERSION: Joi.string().min(1).required(),
        QUALIFICATION_RULES_VERSION: Joi.string().min(1).required(),
        N8N_QUALIFICATION_WEBHOOK_URL: Joi.string().uri().required(),
        N8N_CRM_SYNC_WEBHOOK_URL: Joi.string().uri().required(),
        N8N_FOLLOW_UP_WEBHOOK_URL: Joi.string().uri().required(),
        N8N_SALES_NOTIFICATION_WEBHOOK_URL: Joi.string().uri().required(),
        NESTJS_TO_N8N_SIGNING_SECRET: Joi.string().min(16).required(),
        N8N_TO_NESTJS_SIGNING_SECRET: Joi.string().min(16).required(),
        WORKFLOW_DISPATCH_INTERVAL_MS: Joi.number().integer().positive().default(2000),
        WORKFLOW_DISPATCH_BATCH_SIZE: Joi.number().integer().positive().default(10),
        WORKFLOW_DISPATCH_TIMEOUT_MS: Joi.number().integer().positive().default(10000),
        WORKFLOW_TIMEOUT_MS: Joi.number().integer().positive().default(300000),
        WORKFLOW_MAX_ATTEMPTS: Joi.number().integer().min(1).default(3),
      }),
      validationOptions: {
        abortEarly: false,
        allowUnknown: true,
      },
    }),
    PrismaModule,
    ServiceAuthModule,
    HealthModule,
    LeadsModule,
    QualificationModule,
    WorkflowsModule,
  ],
})
export class AppModule {}
