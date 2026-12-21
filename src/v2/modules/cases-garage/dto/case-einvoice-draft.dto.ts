import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import {
  EinvoiceBuyerRole,
  EinvoiceDraftStatus,
} from '../entities/case-einvoice-draft-garage.entity';

export class CaseEinvoiceDraftRoleDto {
  @ApiProperty({ enum: EinvoiceBuyerRole })
  @IsEnum(EinvoiceBuyerRole)
  buyerRole: EinvoiceBuyerRole;
}

export interface CaseEinvoiceDraftResponse {
  id: string;
  buyerRole: EinvoiceBuyerRole;
  status: EinvoiceDraftStatus;
  attempt: number;
  transactionUuid: string;
  supplierTaxCode: string;
  templateCode: string;
  invoiceSeries: string;
  totalAmountWithTax: number;
  invoiceNo: string | null;
  reservationCode: string | null;
  issuedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

export interface CaseEinvoiceDraftsResponse {
  items: CaseEinvoiceDraftResponse[];
  extraData: {
    /** Người mua còn tạo được nháp (phiếu muốn xuất hóa đơn và phần tiền > 0). */
    availableRoles: EinvoiceBuyerRole[];
    /** Trang SInvoice để mở nháp/hóa đơn (Viettel không có link riêng từng nháp). */
    portalUrl: string;
  };
}

export interface CaseEinvoiceDraftCreateResponse {
  /** `false` khi đã có nháp: trả nháp cũ, không gửi lại Viettel. */
  created: boolean;
  draft: CaseEinvoiceDraftResponse;
}

export interface CaseEinvoicePdfResponse {
  fileName: string;
  /** PDF base64. */
  base64: string;
}
