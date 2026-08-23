import type { Request } from 'express';

export interface AdminPrincipal {
  id: string;
  role: 'ADMIN';
}

export type AdminRequest = Request & {
  admin?: AdminPrincipal;
};
