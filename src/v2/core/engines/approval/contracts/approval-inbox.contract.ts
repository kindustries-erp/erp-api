import type { RbacPermissionRequirement } from '@/v2/core/platform/rbac';

/** Người đang xem hộp duyệt và chi nhánh đang chọn (nếu có). */
export interface ApprovalInboxContext {
  userId: string;
  branchId?: string;
  /**
   * Quyền duyệt bị giới hạn chi nhánh: chỉ lấy chứng từ thuộc các chi nhánh này,
   * không kèm chứng từ chưa gán chi nhánh. Ưu tiên hơn `branchId`.
   */
  strictBranchIds?: string[];
}

/** Một chứng từ đang chờ duyệt, đã quy về hình dạng chung của hộp duyệt. */
export interface ApprovalInboxItem {
  /** Loại chứng từ, do module cụ thể đặt (lõi không biết danh sách loại). */
  docType: string;
  id: string;
  docNo: string | null;
  summary: string | null;
  amount: number | null;
  requesterId: string | null;
  requesterName: string | null;
  branchId: string | null;
  branchName: string | null;
  /** Thời điểm gửi duyệt; nguồn không có bước gửi thì dùng thời điểm tạo. */
  submittedAt: string;
  /** Người duyệt được chỉ định; null khi duyệt theo quyền. */
  approverId: string | null;
}

/**
 * Một nguồn chứng từ chờ duyệt. Module cụ thể cài đặt; lớp gom chỉ gọi nguồn
 * khi người xem có đủ `permissions`, nên nguồn không tự kiểm quyền.
 */
export interface ApprovalInboxSource {
  readonly docType: string;
  /** Quyền cần có để duyệt loại chứng từ này (phải đủ mọi quyền). */
  readonly permissions: readonly RbacPermissionRequirement[];
  count(ctx: ApprovalInboxContext): Promise<number>;
  /** Tối đa `limit` chứng từ chờ duyệt, mới nhất trước. */
  list(ctx: ApprovalInboxContext, limit: number): Promise<ApprovalInboxItem[]>;
}
