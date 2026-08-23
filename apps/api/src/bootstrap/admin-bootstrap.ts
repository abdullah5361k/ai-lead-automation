import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { stdin, stdout } from 'node:process';

import { AppModule } from '../app.module';
import { AdminBootstrapError, AdminBootstrapService } from '../auth/admin-bootstrap.service';

function getEmailArgument(): string {
  const index = process.argv.indexOf('--email');
  const email = index >= 0 ? process.argv[index + 1] : undefined;
  if (!email || email.startsWith('-')) {
    throw new AdminBootstrapError('Usage: pnpm admin:bootstrap --email admin@example.com');
  }
  return email;
}

function assertSafeDatabase(config: ConfigService): void {
  const databaseUrl = config.getOrThrow<string>('DATABASE_URL');
  const databaseName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//u, ''));
  if (databaseName === 'ai_lead_automation_test') {
    throw new AdminBootstrapError(
      'The operator bootstrap command cannot target the test database.',
    );
  }
}

async function readHiddenPassword(): Promise<string> {
  if (!stdin.isTTY || !stdout.isTTY) {
    const secret = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    if (!secret) {
      throw new AdminBootstrapError(
        'Non-interactive bootstrap requires ADMIN_BOOTSTRAP_PASSWORD from an external secret source.',
      );
    }
    return secret;
  }

  stdout.write('Password: ');
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  return new Promise<string>((resolve, reject) => {
    let password = '';
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          reject(new AdminBootstrapError('Bootstrap cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          resolve(password);
          return;
        }
        if (character === '\u007f') {
          password = password.slice(0, -1);
          continue;
        }
        password += character;
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const config = app.get(ConfigService);
    assertSafeDatabase(config);
    const email = getEmailArgument();
    const password = await readHiddenPassword();
    const bootstrap = app.get(AdminBootstrapService);
    const admin = await bootstrap.create(email, password);
    stdout.write(`Created administrator ${admin.email} (${admin.id}).\n`);
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Administrator bootstrap failed.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
