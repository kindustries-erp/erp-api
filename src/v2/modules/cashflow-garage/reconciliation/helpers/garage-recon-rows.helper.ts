import {
  parseImportDate,
  parseImportNumber,
  type ImportPrimitive,
} from '@/v2/core/engines/xlsx';

import {
  GARAGE_PAYMENT_METHODS,
  getGarageContentsForType,
} from '../../rules/cashflow-catalog';
import { GARAGE_RECON_HINTS } from './garage-recon-hints';
import {
  GARAGE_RECON_CASE_LOCKED_KEYS,
  GARAGE_RECON_COLUMNS,
  isGarageReconCaseRowKey,
  type GarageReconColumnKey,
} from './garage-recon-columns';
import {
  codeOfLabel,
  GARAGE_RECON_PAYER_LABELS,
  GARAGE_RECON_STATUS_LABELS,
  GARAGE_RECON_TYPE_LABELS,
} from './garage-recon-labels';
import type { GarageReconParsedRow } from './garage-recon-parse.helper';
import { squashText } from './garage-recon-snapshot.helper';
import type {
  GarageReconCaseInfo,
  GarageReconExportSnapshot,
  GarageReconSnapshotRow,
  GarageReconTexts,
} from './garage-recon.types';

/** Phiếu mới đọc từ một dòng file, đã đổi nhãn sang mã. */
export interface GarageReconDraft {
  voucherType: 'RECEIPT' | 'PAYMENT';
  transDate: string;
  payerType: 'KH' | 'BH' | null;
  partnerName: string | null;
  amount: number;
  paymentMethod: string;
  managementCode: string | null;
  paymentContent: string;
  status: 'PAID' | 'PENDING' | 'APPROVED' | 'EXPECTED';
  note: string | null;
}

export interface GarageReconUploadedRow {
  rowNumber: number;
  /** null: dòng người dùng thêm ở vùng trống cuối file. */
  key: number | null;
  caseId: string;
  /** Có: dòng phiếu tải từ hệ thống. */
  voucherId: string | null;
  texts: GarageReconTexts;
  /** Chỉ dòng mới (không có `voucherId`). */
  draft: GarageReconDraft | null;
}

export interface GarageReconRowError {
  rowNumber: number;
  message: string;
  /** Cách sửa, hiện trong drawer xem trước. */
  hint?: string | null;
  /** Sheet sinh lỗi; mặc định sheet Đối chiếu. */
  sheet?: 'RECON' | 'INVOICE';
}

const header = (key: GarageReconColumnKey) =>
  GARAGE_RECON_COLUMNS.find((c) => c.key === key)?.header ?? key;

const money = (n: number) => Math.round(n * 100) / 100;

function lockedValue(
  info: GarageReconCaseInfo,
  snap: GarageReconSnapshotRow,
  key: (typeof GARAGE_RECON_CASE_LOCKED_KEYS)[number],
): string {
  return key === 'voucherCode' ? (snap.voucherCode ?? '') : info.code;
}

/** Ô khóa bị sửa so với ảnh chụp: trả tên cột. */
function changedLockedColumn(
  row: GarageReconParsedRow,
  info: GarageReconCaseInfo,
  snap: GarageReconSnapshotRow,
): string | null {
  for (const key of GARAGE_RECON_CASE_LOCKED_KEYS) {
    const expected = lockedValue(info, snap, key);
    if (squashText(row.cells[key]) !== squashText(expected)) {
      return header(key);
    }
  }
  return null;
}

/** Ngày trong file → YYYY-MM-DD theo giờ Việt Nam. */
export function toVnDay(value: ImportPrimitive): string | null {
  const date = parseImportDate(value);
  if (!date) return null;
  return new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Ô điền của dòng, chuẩn hóa như lúc ghi file (để so với ảnh chụp). */
export function uploadedTexts(row: GarageReconParsedRow): GarageReconTexts {
  const c = row.cells;
  const amount = c.amount === undefined ? null : parseImportNumber(c.amount);
  return {
    type: squashText(c.type),
    date: (c.date !== undefined && toVnDay(c.date)) || squashText(c.date),
    payer: squashText(c.payer),
    partner: squashText(c.partner),
    amount: amount === null ? squashText(c.amount) : money(amount),
    method: squashText(c.method),
    managementCode: squashText(c.managementCode),
    content: squashText(c.content),
    status: squashText(c.status),
    note: squashText(c.note),
  };
}

/** Đọc một dòng mới thành phiếu; lỗi thì trả thông báo. */
export function readDraft(
  row: GarageReconParsedRow,
): GarageReconDraft | string {
  const c = row.cells;
  const voucherType = codeOfLabel(GARAGE_RECON_TYPE_LABELS, c.type);
  if (!voucherType) return `${header('type')}: chọn Thu hoặc Chi`;
  const amount = c.amount === undefined ? null : parseImportNumber(c.amount);
  if (amount === null || amount <= 0) {
    return `${header('amount')}: nhập số lớn hơn 0`;
  }
  const transDate = c.date === undefined ? null : toVnDay(c.date);
  if (!transDate) return `${header('date')}: ngày không hợp lệ`;
  const method = squashText(c.method);
  if (!GARAGE_PAYMENT_METHODS.includes(method)) {
    return `${header('method')}: chọn trong danh sách`;
  }
  const content = squashText(c.content);
  if (!getGarageContentsForType(voucherType).includes(content)) {
    return `${header('content')}: "${content}" không thuộc phiếu ${GARAGE_RECON_TYPE_LABELS[voucherType].toLowerCase()}`;
  }
  let payerType: 'KH' | 'BH' | null = null;
  if (voucherType === 'RECEIPT' && c.payer !== undefined) {
    payerType = codeOfLabel(GARAGE_RECON_PAYER_LABELS, c.payer);
    if (!payerType) return `${header('payer')}: chọn KH hoặc BH`;
  }
  let status: GarageReconDraft['status'] =
    voucherType === 'RECEIPT' ? 'PAID' : 'PENDING';
  if (c.status !== undefined) {
    const code = codeOfLabel(GARAGE_RECON_STATUS_LABELS, c.status);
    if (!code) return `${header('status')}: chọn trong danh sách`;
    status = code;
  }
  return {
    voucherType,
    transDate,
    payerType,
    partnerName: squashText(c.partner) || null,
    amount: money(amount),
    paymentMethod: method,
    managementCode: squashText(c.managementCode) || null,
    paymentContent: content,
    status,
    note: squashText(c.note) || null,
  };
}

/** Tìm PDV cho dòng thêm ở vùng trống theo Mã PDV (chỉ trong các PDV của file). */
function caseByCode(
  snapshot: GarageReconExportSnapshot,
  code: string,
): GarageReconCaseInfo | string {
  const wanted = code.toUpperCase();
  const hits = Object.values(snapshot.cases).filter(
    (c) => c.code.toUpperCase() === wanted,
  );
  if (!hits.length) return `Mã PDV "${code}" không có trong file đã tải`;
  if (hits.length > 1) {
    return `Mã PDV "${code}" có ở nhiều tài khoản, điền vào dòng trống ngay dưới PDV đó`;
  }
  return hits[0];
}

/**
 * Khớp dòng file với ảnh chụp bằng khóa dòng lưu ở server; sửa ô khóa thì loại cả dòng.
 * Dòng phiếu có sẵn trả ô điền để so; dòng mới đọc thành phiếu nháp.
 */
export function readGarageReconRows(input: {
  parsed: GarageReconParsedRow[];
  snapshot: GarageReconExportSnapshot;
}): { rows: GarageReconUploadedRow[]; errors: GarageReconRowError[] } {
  const { parsed, snapshot } = input;
  const byKey = new Map(snapshot.rows.map((r) => [r.key, r]));
  // Khóa dòng xuất hiện hai lần (chép dòng) thì không biết dòng nào là gốc: loại cả hai.
  const keyCount = new Map<number, number>();
  for (const row of parsed) {
    const k = Number(row.cells.rowKey);
    if (row.cells.rowKey !== undefined)
      keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
  }
  const rows: GarageReconUploadedRow[] = [];
  const errors: GarageReconRowError[] = [];
  for (const row of parsed) {
    const fail = (message: string, hint: string) =>
      errors.push({ rowNumber: row.rowNumber, message, hint, sheet: 'RECON' });
    const rawKey = row.cells.rowKey;
    if (isGarageReconCaseRowKey(rawKey)) {
      fail(
        'Dòng PDV chỉ để xem, thêm phiếu ở dòng ngay dưới PDV',
        GARAGE_RECON_HINTS.caseRow,
      );
      continue;
    }
    let snap: GarageReconSnapshotRow | null = null;
    let info: GarageReconCaseInfo;
    if (rawKey !== undefined) {
      snap = byKey.get(Number(rawKey)) ?? null;
      if (!snap || (keyCount.get(snap.key) ?? 0) > 1) {
        fail(
          `${header('rowKey')} không hợp lệ (dòng bị chép?)`,
          GARAGE_RECON_HINTS.lockedColumn,
        );
        continue;
      }
      info = snapshot.cases[snap.caseId];
      const locked = changedLockedColumn(row, info, snap);
      if (locked) {
        fail(
          `Cột "${locked}" bị sửa, dòng này không được áp`,
          GARAGE_RECON_HINTS.lockedColumn,
        );
        continue;
      }
    } else {
      if (row.cells.voucherCode !== undefined) {
        fail(
          `${header('voucherCode')} chỉ có ở dòng tải từ hệ thống`,
          GARAGE_RECON_HINTS.voucherCode,
        );
        continue;
      }
      const found = caseByCode(snapshot, squashText(row.cells.caseCode));
      if (typeof found === 'string') {
        fail(
          row.cells.caseCode === undefined ? 'Thiếu Mã PDV' : found,
          GARAGE_RECON_HINTS.caseCode,
        );
        continue;
      }
      info = found;
    }
    const texts = uploadedTexts(row);
    if (snap?.voucherId) {
      rows.push({
        rowNumber: row.rowNumber,
        key: snap.key,
        caseId: info.id,
        voucherId: snap.voucherId,
        texts,
        draft: null,
      });
      continue;
    }
    const draft = readDraft(row);
    if (typeof draft === 'string') {
      fail(draft, GARAGE_RECON_HINTS.rule);
      continue;
    }
    rows.push({
      rowNumber: row.rowNumber,
      key: snap?.key ?? null,
      caseId: info.id,
      voucherId: null,
      texts,
      draft,
    });
  }
  return { rows, errors };
}
