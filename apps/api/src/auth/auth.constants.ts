export const ADMIN_SESSION_COOKIE = 'admin_session';
export const ADMIN_SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const ADMIN_ISSUER = 'ai-lead-automation-api';
export const ADMIN_AUDIENCE = 'ai-lead-automation-admin';
export const ADMIN_ROLE = 'ADMIN' as const;

export const DUMMY_ADMIN_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,p=1,t=3$TPZg8QbmTIIZ8xsl1nWfnQ$kCPh/h5Pggvz/HPrBwRNkGU61NjoozVL4ZncN1ULJL8';
