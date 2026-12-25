export type PartnerType = 'CUSTOMER' | 'VENDOR' | string;
export type PartnerStatus = 'ACTIVE' | 'INACTIVE' | string;

export interface IBusinessPartner {
  id?: string;
  code: string;
  name: string;
  displayName?: string | null;
  partnerType: PartnerType;
  taxCode?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  contactName?: string | null;
  status: PartnerStatus;
  notes?: string | null;
  isDeleted?: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface IBusinessPartnerOption {
  partnerId: string;
  code: string;
  name: string;
  taxCode: string | null;
  partnerType: string;
  source: 'MASTER' | 'INVOICE';
}

/**
 * Phân hệ mà một đối tác thuộc về. Danh mục đối tác là một, mỗi phân hệ chỉ là một nhãn kèm vai trò và mã riêng.
 * Thêm phân hệ mới thì thêm vào đây (cột `group_key` là varchar, không cần migration).
 */
export const PARTNER_SCOPE_GROUPS = ['GARAGE', 'VINFAST'] as const;
export type PartnerScopeGroup = (typeof PARTNER_SCOPE_GROUPS)[number];

export const PARTNER_SCOPE_ROLES = ['CUSTOMER', 'VENDOR', 'BOTH'] as const;
export type PartnerScopeRole = (typeof PARTNER_SCOPE_ROLES)[number];

/** `SAME_ENTITY`: hai bản ghi là một đối tượng (xem gộp công nợ được). `RELATED`: chỉ tham chiếu. */
export const PARTNER_LINK_TYPES = ['SAME_ENTITY', 'RELATED'] as const;
export type PartnerLinkType = (typeof PARTNER_LINK_TYPES)[number];
