import type { DataSource } from 'typeorm';
import {
  approvalInboxScopeSql,
  type ApprovalInboxContext,
  type ApprovalInboxItem,
  type ApprovalInboxSource,
} from '@/v2/core/engines/approval';
import type { RbacPermissionRequirement } from '@/v2/core/platform/rbac';

/** Cách lọc chi nhánh, lấy đúng theo danh sách của module gốc. */
export type ApprovalInboxBranchMode = 'none' | 'column' | 'array';

/**
 * Khai báo một nguồn chứng từ chờ duyệt đọc bằng SQL. Mọi giá trị là hằng trong
 * code (tên bảng, biểu thức cột với alias `h`), không nhận từ người dùng.
 */
export interface SqlApprovalInboxSourceConfig {
  docType: string;
  permissions: readonly RbacPermissionRequirement[];
  table: string;
  pendingStatus: string;
  /** JOIN bổ sung (ví dụ tên chi nhánh). */
  joins?: string;
  docNo: string;
  summary: string;
  amount: string;
  requesterId: string;
  requesterName: string;
  branchId: string;
  branchName: string;
  submittedAt: string;
  /** Cột người duyệt được chỉ định; bỏ trống khi loại này duyệt theo quyền. */
  approverColumn?: string;
  /** Cột người tạo (uuid); chỉ khai báo khi loại này cấm tự duyệt. */
  creatorColumn?: string;
  branchMode: ApprovalInboxBranchMode;
}

interface InboxRow {
  id: string;
  doc_no: string | null;
  summary: string | null;
  amount: string | number | null;
  requester_id: string | null;
  requester_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  submitted_at: Date | string;
  approver_id: string | null;
}

/** Nguồn hộp duyệt chỉ đọc, dựng truy vấn từ khai báo. */
export class SqlApprovalInboxSource implements ApprovalInboxSource {
  readonly docType: string;
  readonly permissions: readonly RbacPermissionRequirement[];

  constructor(
    private readonly dataSource: Pick<DataSource, 'query'>,
    private readonly config: SqlApprovalInboxSourceConfig,
  ) {
    this.docType = config.docType;
    this.permissions = config.permissions;
  }

  async count(ctx: ApprovalInboxContext): Promise<number> {
    const { where, params } = this.buildWhere(ctx);
    const rows: Array<{ count: string | number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count FROM ${this.config.table} h WHERE ${where}`,
      params,
    );
    return Number(rows[0]?.count ?? 0);
  }

  async list(
    ctx: ApprovalInboxContext,
    limit: number,
  ): Promise<ApprovalInboxItem[]> {
    const c = this.config;
    const { where, params } = this.buildWhere(ctx);
    params.push(limit);
    const approver = c.approverColumn ? `h.${c.approverColumn}` : 'NULL';
    const rows: InboxRow[] = await this.dataSource.query(
      `SELECT h.id AS id, ${c.docNo} AS doc_no, ${c.summary} AS summary, ` +
        `${c.amount} AS amount, ${c.requesterId} AS requester_id, ` +
        `${c.requesterName} AS requester_name, ${c.branchId} AS branch_id, ` +
        `${c.branchName} AS branch_name, ${c.submittedAt} AS submitted_at, ` +
        `${approver} AS approver_id ` +
        `FROM ${c.table} h ${c.joins ?? ''} WHERE ${where} ` +
        `ORDER BY submitted_at DESC, h.id DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map((row) => this.toItem(row));
  }

  private buildWhere(ctx: ApprovalInboxContext): {
    where: string;
    params: unknown[];
  } {
    const c = this.config;
    const params: unknown[] = [c.pendingStatus];
    const parts = ['h.is_deleted = false', 'h.status = $1'];
    if (c.approverColumn || c.creatorColumn) {
      params.push(ctx.userId);
      parts.push(approvalInboxScopeSql('h', params.length, c));
    }
    if (ctx.strictBranchIds && c.branchMode !== 'none') {
      params.push(ctx.strictBranchIds);
      const p = `$${params.length}::uuid[]`;
      parts.push(
        c.branchMode === 'column'
          ? `h.branch_id = ANY(${p})`
          : `h.branch_ids && ${p}`,
      );
    } else if (ctx.branchId && c.branchMode !== 'none') {
      params.push(ctx.branchId);
      const p = `$${params.length}::uuid`;
      parts.push(
        c.branchMode === 'column'
          ? `h.branch_id = ${p}`
          : `(cardinality(h.branch_ids) = 0 OR ${p} = ANY(h.branch_ids))`,
      );
    }
    return { where: parts.join(' AND '), params };
  }

  private toItem(row: InboxRow): ApprovalInboxItem {
    return {
      docType: this.docType,
      id: row.id,
      docNo: row.doc_no,
      summary: row.summary,
      amount: row.amount == null ? null : Number(row.amount),
      requesterId: row.requester_id,
      requesterName: row.requester_name,
      branchId: row.branch_id,
      branchName: row.branch_name,
      submittedAt: new Date(row.submitted_at).toISOString(),
      approverId: row.approver_id,
    };
  }
}
