import { BadRequestException, NotFoundException } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraCaseLinkedInvoice } from '@/kgara-api-core/entities/kgara_case_linked_invoice.entity';
import { refreshOjDebtFlag } from '@/kgara-api-core/helpers/kgara-oj-debt-rule.helper';

/** Liên kết hóa đơn ở bảng V1, dạng thuần để service V2 và audit dùng. */
export interface LegacyLinkedInvoice {
  id: string;
  caseDbId: string;
  invoiceId: string;
  linkType: 'IN' | 'OUT';
  note: string | null;
  grossProfitId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface LegacyLinkedInvoiceInput {
  invoiceId: string;
  linkType?: 'IN' | 'OUT';
  note?: string;
}

export interface LegacyLinkResult {
  created: LegacyLinkedInvoice[];
  /** Hóa đơn đã gắn vào phiếu từ trước nên bỏ qua. */
  skippedInvoiceIds: string[];
}

const INVOICES_SQL = `SELECT id::text AS id, UPPER(COALESCE(direction, '')) AS direction,
  is_deleted AS "isDeleted"
  FROM erp_invoices WHERE id = ANY($1::uuid[])`;

function toPlain(row: KgaraCaseLinkedInvoice): LegacyLinkedInvoice {
  return {
    id: row.id,
    caseDbId: row.caseDbId,
    invoiceId: row.invoiceId,
    linkType: row.linkType,
    note: row.note ?? null,
    grossProfitId: row.grossProfitId ?? null,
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
  items: Array<
    Required<Pick<LegacyLinkedInvoiceInput, 'invoiceId' | 'linkType'>>
  >,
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
export async function insertLegacyLinkedInvoices(
  m: EntityManager,
  caseId: string,
  input: LegacyLinkedInvoiceInput[],
): Promise<LegacyLinkResult> {
  const unique = new Map<
    string,
    LegacyLinkedInvoiceInput & { linkType: 'IN' | 'OUT' }
  >();
  for (const item of input) {
    if (!unique.has(item.invoiceId)) {
      unique.set(item.invoiceId, { ...item, linkType: item.linkType ?? 'OUT' });
    }
  }
  const items = [...unique.values()];
  if (items.length === 0) return { created: [], skippedInvoiceIds: [] };
  await assertInvoices(m, items);

  const existing = await m.find(KgaraCaseLinkedInvoice, {
    where: { caseDbId: caseId, invoiceId: In(items.map((i) => i.invoiceId)) },
    select: { id: true, invoiceId: true },
  });
  const linked = new Set(existing.map((e) => e.invoiceId));
  const created: LegacyLinkedInvoice[] = [];
  for (const item of items.filter((i) => !linked.has(i.invoiceId))) {
    const row = m.create(KgaraCaseLinkedInvoice, {
      caseDbId: caseId,
      invoiceId: item.invoiceId,
      linkType: item.linkType,
      note: item.note?.trim() || undefined,
    });
    created.push(toPlain(await m.save(KgaraCaseLinkedInvoice, row)));
  }
  return { created, skippedInvoiceIds: [...linked] };
}

/** Đọc và khóa một liên kết của phiếu. Không có thì trả null. */
export async function lockLegacyLinkedInvoice(
  m: EntityManager,
  caseId: string,
  linkedId: string,
): Promise<LegacyLinkedInvoice | null> {
  const row = await m.findOne(KgaraCaseLinkedInvoice, {
    where: { id: linkedId, caseDbId: caseId },
    lock: { mode: 'pessimistic_write' },
  });
  return row ? toPlain(row) : null;
}

/** Gỡ đúng một liên kết; không đụng hóa đơn, cấn trừ hay net-off. */
export async function deleteLegacyLinkedInvoice(
  m: EntityManager,
  caseId: string,
  linkedId: string,
): Promise<void> {
  const result = await m.delete(KgaraCaseLinkedInvoice, {
    id: linkedId,
    caseDbId: caseId,
  });
  if (result.affected !== 1) {
    throw new NotFoundException('Không tìm thấy liên kết hóa đơn của vụ việc.');
  }
}

/**
 * Tính lại cờ công nợ OJ ở `kgara_cases` theo luật V1 (`refreshOjDebtFlag`). Trả giá trị mới của
 * `excludeFromDebt` khi có đổi, `null` khi không đổi hoặc phiếu không phải OJ.
 */
export async function refreshLegacyOjDebtFlag(
  m: EntityManager,
  caseId: string,
): Promise<boolean | null> {
  if (!(await refreshOjDebtFlag(m, caseId))) return null;
  const row = await m.findOne(KgaraCase, {
    where: { id: caseId },
    select: { id: true, excludeFromDebt: true },
  });
  return row ? Boolean(row.excludeFromDebt) : null;
}
