import type { Request, Response, NextFunction } from 'express';
import { db, ensureDefaultWorkspace } from './db.ts';
import type { User } from '../src/types.ts';

export interface AuthedRequest extends Request {
  user?: User;
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  req.user = ensureDefaultWorkspace();
  next();
}

export function requireCompanyAccess(companyIdParam: string | number, userId: number) {
  const companyId = Number(companyIdParam);
  if (!Number.isInteger(companyId) || companyId <= 0) return null;
  const company = db
    .prepare(`SELECT * FROM companies WHERE id = ? AND user_id = ?`)
    .get(companyId, userId) as Record<string, unknown> | undefined;
  return company ?? null;
}
