import type { Response } from 'express';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { XLSX_CONTENT_TYPE } from '@/v2/core/engines/xlsx';

export interface RequestWithUser {
  user?: { sub?: string };
}

export const actorOf = (req: RequestWithUser): string | null =>
  req.user?.sub ?? null;

export const canAssets = (action: ErpAction) => ({
  resource: ErpResource.FIXED_ASSETS,
  action,
});

export const auditAssets = (actionType: string) => ({
  module: 'FIXED_ASSETS',
  actionType,
  entityType: 'FIXED_ASSET',
});

export function sendXlsx(res: Response, buffer: Buffer, name: string): void {
  res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(buffer);
}
