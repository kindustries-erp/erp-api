import { Injectable } from '@nestjs/common';

import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { ErpAction } from '@/v2/core/platform/rbac';
import { FileAttachmentsService } from '@/v2/modules/file-attachments-management';

import type { CashflowManagementCaller } from './cashflow-vouchers-management.facade';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';

const OWNER = FileOwnerType.CASHFLOW_MANAGEMENT_VOUCHER;

/**
 * Tệp đính kèm của dòng sao kê / sổ quỹ. Mỗi lệnh kiểm chi nhánh và quyền theo nguồn thật của dòng trước,
 * rồi mới gọi kho tệp chung.
 */
@Injectable()
export class CashflowAttachmentsFacade {
  constructor(
    private readonly files: FileAttachmentsService,
    private readonly query: CashflowManagementQueryService,
    private readonly access: CashflowSourceAccessService,
  ) {}

  async list(caller: CashflowManagementCaller, id: string) {
    await this.guard(caller, id, ErpAction.READ);
    return this.files.listForOwner(OWNER, id);
  }

  async upload(
    caller: CashflowManagementCaller,
    id: string,
    files: Express.Multer.File[] | undefined,
    category?: FileCategory,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    return this.files.uploadForOwner({
      ownerType: OWNER,
      ownerId: id,
      files: files ?? [],
      category: category ?? FileCategory.KHAC,
      userId: caller.userId || null,
    });
  }

  async downloadUrl(
    caller: CashflowManagementCaller,
    id: string,
    attachmentId: string,
    inline = false,
  ) {
    await this.guard(caller, id, ErpAction.READ);
    return this.files.downloadUrlForOwner(OWNER, id, attachmentId, inline);
  }

  async content(
    caller: CashflowManagementCaller,
    id: string,
    attachmentId: string,
  ) {
    await this.guard(caller, id, ErpAction.READ);
    return this.files.downloadContentForOwner(OWNER, id, attachmentId);
  }

  async remove(
    caller: CashflowManagementCaller,
    id: string,
    attachmentId: string,
  ) {
    await this.guard(caller, id, ErpAction.UPDATE);
    return this.files.deleteForOwner(
      OWNER,
      id,
      attachmentId,
      caller.userId || null,
    );
  }

  private async guard(
    caller: CashflowManagementCaller,
    id: string,
    action: ErpAction,
  ): Promise<void> {
    const source = await this.query.sourceTypeOf(id, caller.branchId);
    await this.access.assertSource(caller.userId, source, action);
  }
}
