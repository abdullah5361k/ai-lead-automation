import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';

import { HealthModule } from './health/health.module';
import { LeadsModule } from './leads/leads.module';
import { PrismaModule } from './prisma/prisma.module';
import { QualificationModule } from './qualification/qualification.module';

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
        QUALIFICATION_RULES_VERSION: Joi.string().min(1).required(),
      }),
      validationOptions: {
        abortEarly: false,
        allowUnknown: true,
      },
    }),
    PrismaModule,
    HealthModule,
    LeadsModule,
    QualificationModule,
  ],
})
export class AppModule {}
