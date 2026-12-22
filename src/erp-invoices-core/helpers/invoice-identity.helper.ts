import { FindOptionsWhere } from 'typeorm';

import {
  buildInvoiceIdentityWhere as buildCoreIdentityWhere,
  InvoiceIdentityInput,
} from '@/v2/core/engines/einvoice-gdt/helpers/invoice-identity.helper';

import { ErpInvoice } from '../entities/erp_invoice.entity';

/** Đã chuyển sang lõi V2 `einvoice-gdt-core`; bản V1 cố định kiểu `ErpInvoice`. */
export {
  pickOriginalInvoiceCandidate,
  type InvoiceIdentityInput,
} from '@/v2/core/engines/einvoice-gdt/helpers/invoice-identity.helper';

export function buildInvoiceIdentityWhere(
  input: InvoiceIdentityInput,
): FindOptionsWhere<ErpInvoice> {
  return buildCoreIdentityWhere<ErpInvoice>(input);
}
