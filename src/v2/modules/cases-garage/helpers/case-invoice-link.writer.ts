import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import { CaseInvoiceLinkGarage } from '../entities/case-invoice-link-garage.entity';

/**
 * Liên kết hóa đơn của vụ việc, giữ nguyên hình dạng API cũ (`caseDbId`, `grossProfitId`) để web không phải đổi.
 * `grossProfitId` luôn null: V2 không gắn liên kết với dòng lãi gộp KGara.
 */
export interface CaseInvoiceLink {
  id: string;
  caseDbId: string;
  invoiceId: string;
  linkType: 'IN' | 'OUT';
  note: string | null;
  grossProfitId: null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface CaseInvoiceLinkInput {
  invoiceId: string;
  linkType?: 'IN' | 'OUT';
  note?: string;
}

export interface CaseInvoiceLinkResult {
  created: CaseInvoiceLink[];
  /** Hóa đơn đã gắn vào phiếu từ trước nên bỏ qua. */
  skippedInvoiceIds: string[];
}

const INVOICES_SQL = `SELECT id::text AS id, UPPER(COALESCE(direction, '')) AS direction,
  is_deleted AS "isDeleted"
  FROM finance_invoices WHERE id = ANY($1::uuid[])`;

function toPlain(row: CaseInvoiceLinkGarage): CaseInvoiceLink {
  return {
    id: row.id,
    caseDbId: row.caseId,
    invoiceId: row.invoiceId,
    linkType: row.linkType,
    note: row.note ?? null,
    grossProfitId: null,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

/**
 * Hóa đơn phải tồn tại, chưa xóa và cùng chiều với loại liên kết. Hóa đơn đã hủy hoặc bị thay thế
 * vẫn gắn được để tra cứu; luật OJ tự bỏ qua chúng.
 */
async function assertInvoices(
  m: EntityManager,
  items: Array<Required<Pick<CaseInvoiceLinkInput, 'invoiceId' | 'linkType'>>>,
): Promise<void> {
  const rows: Array<{ id: string; direction: string; isDeleted: boolean }> =
    await m.query(INVOICES_SQL, [items.map((i) => i.invoiceId)]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = items.filter((i) => {
    const inv = byId.get(i.invoiceId);
    return !inv || inv.isDeleted;
  });
  if (missing.length > 0) {
    throw new BadRequestException(
      `Hóa đơn không tồn tại hoặc đã xóa: ${missing.map((i) => i.invoiceId).join(', ')}`,
    );
  }
  const wrong = items.filter(
    (i) => byId.get(i.invoiceId)!.direction !== i.linkType,
  );
  if (wrong.length > 0) {
    throw new BadRequestException(
      `Loại liên kết không khớp chiều hóa đơn (đầu vào/đầu ra): ${wrong.map((i) => i.invoiceId).join(', ')}`,
    );
  }
}

/** Gắn hóa đơn vào phiếu. Thiếu loại thì là đầu ra (OUT); gửi lặp chỉ ghi một dòng. */
export async function insertCaseInvoiceLinks(
  m: EntityManager,
  caseId: string,
  input: CaseInvoiceLinkInput[],
): Promise<CaseInvoiceLinkResult> {
  const unique = new Map<
    string,
    CaseInvoiceLinkInput & { linkType: 'IN' | 'OUT' }
  >();
  for (const item of input) {
    if (!unique.has(item.invoiceId)) {
      unique.set(item.invoiceId, { ...item, linkType: item.linkType ?? 'OUT' });
    }
  }
  const items = [...unique.values()];
  if (items.length === 0) return { created: [], skippedInvoiceIds: [] };
  await assertInvoices(m, items);

  const existing = await m.find(CaseInvoiceLinkGarage, {
    where: { caseId, invoiceId: In(items.map((i) => i.invoiceId)) },
    select: { id: true, invoiceId: true },
  });
  const linked = new Set(existing.map((e) => e.invoiceId));
  const created: CaseInvoiceLink[] = [];
  for (const item of items.filter((i) => !linked.has(i.invoiceId))) {
    const row = m.create(CaseInvoiceLinkGarage, {
      caseId,
      invoiceId: item.invoiceId,
      linkType: item.linkType,
      note: item.note?.trim() || null,
    });
    created.push(toPlain(await m.save(CaseInvoiceLinkGarage, row)));
  }
  return { created, skippedInvoiceIds: [...linked] };
}

/** Đọc và khóa một liên kết của phiếu. Không có thì trả null. */
export async function lockCaseInvoiceLink(
  m: EntityManager,
  caseId: string,
  linkedId: string,
): Promise<CaseInvoiceLink | null> {
  const row = await m.findOne(CaseInvoiceLinkGarage, {
    where: { id: linkedId, caseId },
    lock: { mode: 'pessimistic_write' },
  });
  return row ? toPlain(row) : null;
}

const DEBT_INVOICE_SQL = `SELECT 1 FROM finance_netoff_allocations a
  JOIN debts_garage d ON d.id = a.target_id
 WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
   AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
   AND a.source_id = $1::uuid AND d.case_id = $2::uuid LIMIT 1`;

/** Hóa đơn còn cấn vào khoản nợ của phiếu (module `debt-invoices-garage`) thì phải gỡ cấn trước. */
export async function assertInvoiceNotAllocated(
  m: EntityManager,
  caseId: string,
  invoiceId: string,
): Promise<void> {
  const rows: unknown[] = await m.query(DEBT_INVOICE_SQL, [invoiceId, caseId]);
  if (rows.length) {
    throw new ConflictException(
      'Hóa đơn đang cấn vào khoản công nợ của phiếu. Hãy gỡ cấn ở tab Tài chính rồi gỡ hóa đơn khỏi phiếu.',
    );
  }
}

/** Gỡ đúng một liên kết; không đụng hóa đơn, cấn trừ hay net-off. */
export async function deleteCaseInvoiceLink(
  m: EntityManager,
  caseId: string,
  linkedId: string,
): Promise<void> {
  const result = await m.delete(CaseInvoiceLinkGarage, {
    id: linkedId,
    caseId,
  });
  if (result.affected !== 1) {
    throw new NotFoundException('Không tìm thấy liên kết hóa đơn của vụ việc.');
  }
}
