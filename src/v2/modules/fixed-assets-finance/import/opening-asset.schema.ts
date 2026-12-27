import type { ImportColumnDef, ImportSchema } from '@/v2/core/engines/xlsx';

export interface OpeningAssetRow {
  assetCode: string | null;
  name: string;
  categoryCode: string;
  branchCode: string;
  invoice: string;
  originalCost: number;
  months: number;
  openingMonths: number;
  openingAccumulated: number;
  inUseDate: Date;
  holderName: string | null;
  location: string | null;
  serialNo: string | null;
  note: string | null;
}

const upper = (v: unknown) =>
  typeof v === 'string' ? v.trim().toUpperCase() : v;

const whole = (v: unknown) =>
  Number.isInteger(v) ? null : 'phải là số nguyên';

const optional = (
  key: keyof OpeningAssetRow,
  header: string,
  maxLength: number,
): ImportColumnDef<OpeningAssetRow> => ({
  key,
  header,
  type: 'string',
  maxLength,
});

export const OPENING_ASSET_SCHEMA: ImportSchema<OpeningAssetRow> = {
  sheetName: 'Dau_ky_tai_san',
  uniqueBy: ['assetCode'],
  columns: [
    {
      key: 'assetCode',
      header: 'Mã tài sản',
      type: 'string',
      maxLength: 32,
      transform: upper,
      note: 'Để trống thì hệ thống cấp mã',
    },
    {
      key: 'name',
      header: 'Tên tài sản',
      type: 'string',
      required: true,
      maxLength: 255,
      width: 34,
      example: 'Cầu nâng 2 trụ',
    },
    {
      key: 'categoryCode',
      header: 'Mã nhóm',
      type: 'string',
      required: true,
      transform: upper,
      example: 'MMTB',
    },
    {
      key: 'branchCode',
      header: 'Mã chi nhánh',
      type: 'string',
      required: true,
      transform: upper,
      example: 'PQ',
    },
    {
      key: 'invoice',
      header: 'Hóa đơn',
      type: 'enum',
      enumValues: ['Có', 'Không'],
      required: true,
      example: 'Có',
    },
    {
      key: 'originalCost',
      header: 'Giá gốc',
      type: 'number',
      required: true,
      min: 1,
      example: 60000000,
    },
    {
      key: 'months',
      header: 'Số tháng khấu hao',
      type: 'number',
      required: true,
      min: 1,
      max: 600,
      validate: whole,
      example: 60,
    },
    {
      key: 'openingMonths',
      header: 'Số tháng đã trích',
      type: 'number',
      required: true,
      min: 0,
      max: 600,
      validate: whole,
      example: 12,
      note: 'Tính tới 31/12/2026',
    },
    {
      key: 'openingAccumulated',
      header: 'Hao mòn lũy kế',
      type: 'number',
      required: true,
      min: 0,
      example: 12000000,
      note: 'Tính tới 31/12/2026',
    },
    {
      key: 'inUseDate',
      header: 'Ngày đưa vào sử dụng',
      type: 'date',
      required: true,
      example: '01/01/2026',
    },
    optional('holderName', 'Người giữ', 255),
    optional('location', 'Vị trí', 255),
    optional('serialNo', 'Số máy', 128),
    optional('note', 'Ghi chú', 2000),
  ],
};
