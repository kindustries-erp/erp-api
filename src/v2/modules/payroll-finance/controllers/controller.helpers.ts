import type { Response } from 'express';
import {
  RBAC_BRANCH_SCOPE_REQUEST_KEY,
  type RequestBranchScope,
} from '@/auth/decorators/branch-scoped.decorator';
import { XLSX_CONTENT_TYPE } from '@/v2/core/engines/xlsx';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import type { PayrollActor } from '../payroll.types';

export interface RequestWithUser {
  user?: { sub?: string };
  [RBAC_BRANCH_SCOPE_REQUEST_KEY]?: RequestBranchScope;
}

export const actorIdOf = (req: RequestWithUser) => req.user?.sub ?? null;

export const actorOf = (req: RequestWithUser): PayrollActor => {
  const scope = req[RBAC_BRANCH_SCOPE_REQUEST_KEY];
  return {
    actorId: actorIdOf(req),
    allowedBranchIds: scope?.restricted ? scope.branchIds : null,
  };
};

export const canPayroll = (action: ErpAction) => ({
  resource: ErpResource.PAYROLL,
  action,
});

/** Nhật ký chỉ giữ ai, chi nhánh nào, tháng nào; không ghi số tiền. */
export const auditPayroll = (actionType: string) => ({
  module: 'PAYROLL',
  actionType,
  entityType: 'PAYROLL',
  bodyKeys: [
    'period',
    'branchId',
    'employeeId',
    'effectiveFrom',
    'reason',
    'voucherId',
  ],
});

export function sendXlsx(res: Response, name: string, buffer: Buffer): void {
  res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}
