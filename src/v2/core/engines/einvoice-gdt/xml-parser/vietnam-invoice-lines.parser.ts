import { extractStandardItemCode } from '../helpers/invoice-item-code.helper';
import {
  InvoiceLineOrigin,
  resolveInvoiceLineAmounts,
} from '../helpers/resolve-invoice-line-amounts.helper';
import { normalizeUom } from '../helpers/uom.helper';
import { getTextIn, toNum } from './xml-dom.helper';

export interface ParsedVietnamInvoiceItem extends Partial<InvoiceLineOrigin> {
  itemCode?: string | null;
  description: string;
  unit: string | null;
  quantity: number | null;
  unitPrice: number | null;
  preVatAmount: number;
  vatRate: number | null;
  vatAmount: number;
  discountAmount: number;
  totalAmount: number;
}

/** Tên thẻ của từng trường dòng hàng, khác nhau theo định dạng XML. */
interface LineTags {
  itemCode: string[];
  description: string[];
  unit: string[];
  quantity: string[];
  unitPrice: string[];
  preVat: string[];
  vatRate: string[];
  vat: string[];
  total: string[];
  discount: string[];
  kind: string[];
}

const TT78_TAGS: LineTags = {
  itemCode: [
    'MHHDVu',
    'mhhdvu',
    'MaHHDVu',
    'mahhdvu',
    'MHang',
    'mhang',
    'Ma',
    'ma',
    'MaHang',
    'ma_vt',
  ],
  description: ['THHDVu', 'thhhdvu', 'Ten', 'ten'],
  unit: ['DVTinh', 'dvtinh'],
  quantity: ['SLuong', 'sluong'],
  unitPrice: ['DGia', 'dgia'],
  preVat: ['ThTien', 'thtien'],
  vatRate: ['TSuat', 'tsuat'],
  vat: ['TThue', 'tthue'],
  total: ['ThTCThue', 'thtcthue'],
  discount: ['STCKhau', 'stckhau'],
  kind: ['TChat', 'tchat'],
};

const GENERIC_TAGS: LineTags = {
  itemCode: [
    'ItemCode',
    'itemCode',
    'SKU',
    'sku',
    'PartCode',
    'PartNumber',
    'ProductCode',
  ],
  description: ['ItemName', 'Description'],
  unit: ['UnitName', 'Unit'],
  quantity: ['Quantity'],
  unitPrice: ['UnitPrice'],
  preVat: ['AmountBeforeTax', 'TotalBeforeTax'],
  vatRate: ['VATRate', 'TaxRate'],
  vat: ['VATAmount', 'TaxAmount'],
  total: ['AmountAfterTax'],
  discount: ['DiscountAmount'],
  kind: [],
};

/** Dòng hàng TT78 (`HHDVu`), sắp theo STT trên hóa đơn. */
export function parseTT78Lines(
  elements: ArrayLike<Element>,
): ParsedVietnamInvoiceItem[] {
  return Array.from({ length: elements.length }, (_, index) => {
    const element = elements[index];
    return {
      order: toNum(getTextIn(element, 'STT', 'stt')) || index + 1,
      item: parseLine(element, TT78_TAGS),
    };
  })
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}

/** Dòng hàng của định dạng dùng tên thẻ tiếng Anh (VinFast và tương tự). */
export function parseGenericLines(root: Element): ParsedVietnamInvoiceItem[] {
  const lines =
    ['InvoiceLine', 'Row', 'Item']
      .map((tag) => root.getElementsByTagName(tag))
      .find((found) => found.length > 0) ?? [];
  return Array.from({ length: lines.length }, (_, index) =>
    parseLine(lines[index], GENERIC_TAGS),
  );
}

function parseLine(element: Element, tags: LineTags): ParsedVietnamInvoiceItem {
  const text = (names: string[]) => getTextIn(element, ...names);
  const optionalNumber = (names: string[]) => {
    const raw = text(names);
    return raw ? toNum(raw) : null;
  };

  const rawItemCode = text(tags.itemCode);
  const description = text(tags.description) ?? '';
  const vatRateText = text(tags.vatRate);
  const rate = vatRateText ? toNum(vatRateText) : null;
  const vatRate = rate != null && rate > 1 ? rate / 100 : rate;
  const quantity = optionalNumber(tags.quantity);

  return {
    itemCode:
      rawItemCode ||
      extractStandardItemCode({ description, itemCode: rawItemCode })
        .itemCode ||
      null,
    description,
    unit: normalizeUom(text(tags.unit)),
    quantity,
    vatRate,
    ...resolveInvoiceLineAmounts({
      quantity,
      unitPrice: optionalNumber(tags.unitPrice),
      preVatAmount: optionalNumber(tags.preVat),
      vatRate,
      vatRateText,
      vatAmount: optionalNumber(tags.vat),
      totalAmount: optionalNumber(tags.total),
      discountAmount: optionalNumber(tags.discount),
      kindCode: text(tags.kind),
      extras: readExtras(element),
    }),
  };
}

/** Phần mở rộng `TTKhac` của dòng: `TTruong` → `DLieu`. */
function readExtras(element: Element): Record<string, string> {
  const extras: Record<string, string> = {};
  const blocks = element.getElementsByTagName('TTKhac');
  for (let i = 0; i < blocks.length; i++) {
    const entries = blocks[i].getElementsByTagName('TTin');
    for (let j = 0; j < entries.length; j++) {
      const label = getTextIn(entries[j], 'TTruong');
      const value = getTextIn(entries[j], 'DLieu');
      if (label && value) extras[label] = value;
    }
  }
  return extras;
}
