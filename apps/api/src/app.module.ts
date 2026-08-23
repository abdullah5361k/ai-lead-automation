import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';

import { HealthModule } from './health/health.module';
import { LeadsModule } from './leads/leads.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';
import { ServiceAuthModule } from './common/service-auth/service-auth.module';
import { QualificationModule } from './qualification/qualification.module';
import { WorkflowsModule } from './workflows/workflows.module';

const publicLeadRateLimitDefault = process.env.NODE_ENV === 'test' ? 1000 : 5;
const publicApiRateLimitDefault = process.env.NODE_ENV === 'test' ? 1000 : 60;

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
        ADMIN_JWT_SECRET: Joi.string()
          .custom((value, helpers) => {
            if (Buffer.byteLength(value, 'utf8') < 32) {
              return helpers.message({
                custom: 'ADMIN_JWT_SECRET must contain at least 32 UTF-8 bytes.',
              });
            }
            return value;
          })
          .required(),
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
        ADMIN_LOGIN_RATE_LIMIT_MAX: Joi.number().integer().positive().default(5),
        ADMIN_LOGIN_RATE_LIMIT_WINDOW_MS: Joi.number().integer().positive().default(900000),
        ADMIN_API_RATE_LIMIT_MAX: Joi.number().integer().positive().default(120),
        ADMIN_API_RATE_LIMIT_WINDOW_MS: Joi.number().integer().positive().default(60000),
        PUBLIC_LEAD_RATE_LIMIT_MAX: Joi.number()
          .integer()
          .positive()
          .default(publicLeadRateLimitDefault),
        PUBLIC_LEAD_RATE_LIMIT_WINDOW_MS: Joi.number().integer().positive().default(600000),
        PUBLIC_API_RATE_LIMIT_MAX: Joi.number()
          .integer()
          .positive()
          .default(publicApiRateLimitDefault),
        PUBLIC_API_RATE_LIMIT_WINDOW_MS: Joi.number().integer().positive().default(60000),
      }),
      validationOptions: {
        abortEarly: false,
        allowUnknown: true,
      },
    }),
    PrismaModule,
    AuthModule,
    AdminModule,
    ServiceAuthModule,
    HealthModule,
    LeadsModule,
    QualificationModule,
    WorkflowsModule,
  ],
})
export class AppModule {}
