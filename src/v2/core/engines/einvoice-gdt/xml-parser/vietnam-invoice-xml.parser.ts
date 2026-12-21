/**
 * vietnam-invoice-xml.parser.ts
 *
 * Multi-strategy parser cho hóa đơn điện tử Việt Nam.
 * Hỗ trợ nhiều nguồn: VNPT (TT78), Viettel SInvoice, Vinfast/Latin format, Generic fallback.
 * Không dùng thư viện ngoài — sử dụng Node.js built-in DOMParser.
 */

import { findRelatedInvoiceInTexts } from '../helpers/related-invoice-text.helper';
import {
  extractVinfastItemCode,
  extractStandardItemCode,
} from '../helpers/invoice-item-code.helper';
import { getText, getTextIn, toNum } from './xml-dom.helper';
import {
  parseGenericLines,
  ParsedVietnamInvoiceItem,
  parseTT78Lines,
} from './vietnam-invoice-lines.parser';

export type { ParsedVietnamInvoiceItem } from './vietnam-invoice-lines.parser';

export interface ParsedVietnamInvoice {
  invoiceNo: string;
  serialNo: string | null;
  invoiceDate: string; // YYYY-MM-DD
  sellerName: string | null;
  sellerTaxCode: string | null;
  sellerAddress: string | null;
  sellerBank: string | null;
  buyerName: string | null;
  buyerPersonalName: string | null;
  buyerCccd: string | null;
  buyerTaxCode: string | null;
  buyerAddress: string | null;
  description: string | null;
  preVatAmount: number;
  vatRate: number | null;
  vatAmount: number;
  discountAmount: number;
  totalAmount: number;
  lookupCode: string | null;
  providerLink: string | null;
  rawSource: string; // 'TT78' | 'SINVOICE_V2' | 'VINFAST' | 'GENERIC'
  items: ParsedVietnamInvoiceItem[];
  relatedInvoiceNo?: string | null;
  relatedSerialNo?: string | null;
  relatedInvoiceDate?: string | null;
  relatedNote?: string | null;
}

export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlParseError';
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Chuẩn hóa ngày về YYYY-MM-DD
 * Hỗ trợ: DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY, YYYYMMDD, ISO timestamp
 */
function normalizeDate(raw: string | null): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const s = raw.trim();

  // ISO: YYYY-MM-DD... hoặc YYYY-MM-DDTHH:...
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // DD/MM/YYYY hoặc D/M/YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // YYYYMMDD
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }

  return new Date().toISOString().slice(0, 10);
}

function extractLookupInfo(
  doc: Document,
  sellerTaxCode: string | null,
): { lookupCode: string | null; providerLink: string | null } {
  let lookupCode: string | null = null;
  let providerLink: string | null = null;

  // Scan <TTKhac> blocks
  const ttkhacs = doc.getElementsByTagName('TTKhac');
  for (let i = 0; i < ttkhacs.length; i++) {
    const parent = ttkhacs[i];
    const ttins = parent.getElementsByTagName('TTin');
    for (let j = 0; j < ttins.length; j++) {
      const ttin = ttins[j];
      const truong = getTextIn(ttin, 'TTruong', 'Ten');
      const lowerTruong = (truong || '').toLowerCase();
      if (
        lowerTruong === 'matracuu' ||
        lowerTruong === 'transactionid' ||
        lowerTruong === 'macuutra' ||
        lowerTruong === 'mã tra cứu' ||
        lowerTruong === 'refid'
      ) {
        const value = getTextIn(ttin, 'DLieu', 'KDLieu'); // sometimes DLieu, sometimes they place it differently
        // Wait, standard is <TTruong>MaTraCuu</TTruong><DLieu>123</DLieu>
        const exactValue =
          getTextIn(ttin, 'DLieu') || getTextIn(ttin, 'GiaTri');
        if (exactValue && exactValue !== 'string') lookupCode = exactValue;
      }
    }
  }

  // Guess provider link
  if (sellerTaxCode === '0108926276') {
    // Vinfast
    providerLink = 'https://hoadon.vinfastauto.com/';
  }

  // Generic heuristic for provider link if we know the tags
  if (!providerLink) {
    if (doc.getElementsByTagName('inv:HDon').length > 0) {
      providerLink = 'https://sinvoice.viettel.vn/tracuuhoadon';
    } else if (doc.documentElement.namespaceURI?.includes('vnpt')) {
      providerLink = 'https://hoadondientu.vnpt.vn/';
    } else if (
      doc.documentElement.namespaceURI?.includes('misa') ||
      getText(doc, 'InvoiceTemplateID')
    ) {
      providerLink = 'https://www.meinvoice.vn/tra-cuu/';
    }
  }

  return { lookupCode, providerLink };
}

function extractRelatedInvoiceInfo(
  doc: Document,
  descriptions: (string | null | undefined)[] = [],
): {
  relatedInvoiceNo: string | null;
  relatedSerialNo: string | null;
  relatedInvoiceDate: string | null;
  relatedNote: string | null;
} {
  const containers = [
    doc.getElementsByTagName('TTHDLQuan')[0],
    doc.getElementsByTagName('tthdlquan')[0],
    doc.getElementsByTagName('TTHDGoc')[0],
    doc.getElementsByTagName('tthdgoc')[0],
    doc.getElementsByTagName('TTinHDGoc')[0],
    doc.getElementsByTagName('RelatedInvoice')[0],
    doc.getElementsByTagName('OriginalInvoice')[0],
  ];

  let relatedInvoiceNo: string | null = null;
  let relatedSerialNo: string | null = null;
  let relatedInvoiceDate: string | null = null;
  let relatedNote: string | null = null;

  for (const c of containers) {
    if (!c) continue;
    relatedInvoiceNo =
      getTextIn(
        c,
        'SHDCLQuan',
        'shdclquan',
        'SHDGoc',
        'shdgoc',
        'SoHoaDonGoc',
        'OriginalInvoiceNo',
        'InvoiceNo',
      ) ?? null;
    relatedSerialNo =
      getTextIn(
        c,
        'KHHDCLQuan',
        'khhdclquan',
        'KHHDGoc',
        'khhdgoc',
        'KHHDonGoc',
        'KyHieuGoc',
        'OriginalInvoiceSerial',
        'SerialNo',
      ) ?? null;
    const dateRaw = getTextIn(
      c,
      'NLHDCLQuan',
      'nlhdclquan',
      'NLapGoc',
      'NgayHoaDonGoc',
      'InvoiceDate',
    );
    if (dateRaw) relatedInvoiceDate = normalizeDate(dateRaw);
    relatedNote =
      getTextIn(
        c,
        'GChu',
        'gchu',
        'GChuHDGoc',
        'LDoDChinh',
        'LyDoDieuChinh',
        'Reason',
      ) ?? null;

    if (relatedInvoiceNo) break;
  }

  if (!relatedInvoiceNo) {
    relatedInvoiceNo =
      getText(
        doc,
        'SHDCLQuan',
        'shdclquan',
        'SHDGoc',
        'shdgoc',
        'SoHoaDonGoc',
        'OriginalInvoiceNo',
      ) ?? null;
    relatedSerialNo =
      getText(
        doc,
        'KHHDCLQuan',
        'khhdclquan',
        'KHHDGoc',
        'khhdgoc',
        'KHHDonGoc',
        'KyHieuGoc',
        'OriginalInvoiceSerial',
      ) ?? null;
    const dateRaw = getText(
      doc,
      'NLHDCLQuan',
      'nlhdclquan',
      'NLapGoc',
      'NgayHoaDonGoc',
    );
    if (dateRaw) relatedInvoiceDate = normalizeDate(dateRaw);
    if (!relatedNote) {
      relatedNote =
        getText(doc, 'GChuHDGoc', 'LDoDChinh', 'LyDoDieuChinh') ?? null;
    }
  }

  if (!relatedInvoiceNo) {
    const found = findRelatedInvoiceInTexts([relatedNote, ...descriptions]);
    if (found) {
      relatedInvoiceNo = found.invoiceNo;
      relatedSerialNo = relatedSerialNo || found.serialNo;
    }
  }

  return {
    relatedInvoiceNo: relatedInvoiceNo ? String(relatedInvoiceNo).trim() : null,
    relatedSerialNo: relatedSerialNo ? String(relatedSerialNo).trim() : null,
    relatedInvoiceDate,
    relatedNote,
  };
}

// ---------------------------------------------------------------------------
// Strategy 1: TT78 — Thông tư 78/2021 (VNPT, hầu hết NCC Việt Nam)
// Tag: <HDon> / <TTChung> / <NDHDon>
// ---------------------------------------------------------------------------
function parseTT78(doc: Document): ParsedVietnamInvoice | null {
  const ttchung =
    doc.getElementsByTagName('TTChung')[0] ??
    doc.getElementsByTagName('ttchung')[0];
  const ndhdon =
    doc.getElementsByTagName('NDHDon')[0] ??
    doc.getElementsByTagName('ndhdon')[0];

  if (!ttchung && !ndhdon) return null;

  const invoiceNo =
    getTextIn(ttchung, 'SHDon', 'shdon') ?? getTextIn(doc as any, 'SHDon');
  if (!invoiceNo) return null;

  const serialNo = getTextIn(ttchung, 'KHHDon', 'khhdon') ?? null;
  const dateRaw =
    getTextIn(ttchung, 'NLap', 'nlap') ?? getTextIn(ttchung, 'NHDon', 'nhdon');

  // Bên bán
  const nban =
    ndhdon?.getElementsByTagName('NBan')[0] ??
    ndhdon?.getElementsByTagName('nban')[0] ??
    doc.getElementsByTagName('NBan')[0];
  const sellerName = getTextIn(nban ?? null, 'Ten', 'ten') ?? null;
  const sellerTaxCode = getTextIn(nban ?? null, 'MST', 'mst') ?? null;
  const sellerAddress = getTextIn(nban ?? null, 'DChi', 'dchi') ?? null;
  const sellerBank =
    getTextIn(nban ?? null, 'STKNHang', 'stknhang') ??
    getTextIn(nban ?? null, 'TKNHang', 'tknhang') ??
    null;

  // Bên mua
  const nmua =
    ndhdon?.getElementsByTagName('NMua')[0] ??
    ndhdon?.getElementsByTagName('nmua')[0] ??
    doc.getElementsByTagName('NMua')[0];
  const buyerName = getTextIn(nmua ?? null, 'Ten', 'ten') ?? null;
  const buyerPersonalName =
    getTextIn(
      nmua ?? null,
      'HVTNMHang',
      'hvtnmhang',
      'HoTen',
      'hoten',
      'TNNMua',
      'tnnmua',
      'TenNMua',
      'NMuaHVTNMHang',
    ) ?? null;
  const buyerCccd =
    getTextIn(nmua ?? null, 'CCCD', 'cccd', 'CMND', 'cmnd', 'HoChieu') ?? null;
  const buyerTaxCode = getTextIn(nmua ?? null, 'MST', 'mst') ?? null;
  const buyerAddress = getTextIn(nmua ?? null, 'DChi', 'dchi') ?? null;

  // Tài chính
  const ttoan =
    ndhdon?.getElementsByTagName('TToan')[0] ??
    doc.getElementsByTagName('TToan')[0];
  const preVatRaw =
    getTextIn(ttoan ?? null, 'THTTHDTTLTruocThue', 'thtthddtttltruocthue') ??
    getTextIn(ttoan ?? null, 'TgTCThue', 'tgtcthue') ??
    getTextIn(ttoan ?? null, 'TongTienHangTruocThue') ??
    null;
  const vatRateRaw = getTextIn(ttoan ?? null, 'TSuat', 'tsuat') ?? null;
  const vatAmtRaw =
    getTextIn(ttoan ?? null, 'TThue', 'tthue') ??
    getTextIn(ttoan ?? null, 'TgTThue', 'tgtthue') ??
    null;
  const totalRaw =
    getTextIn(ttoan ?? null, 'THTTHDTTLTSauThue', 'thtthddtttltsauthue') ??
    getTextIn(ttoan ?? null, 'TgTTTBSo', 'tgtttbso') ??
    getTextIn(ttoan ?? null, 'TongTienThanhToan') ??
    null;
  const discountRaw =
    getTextIn(ttoan ?? null, 'TgTChietKhau', 'tgtchietkhau') ?? null;

  // Items array
  const hhdvus =
    ndhdon?.getElementsByTagName('HHDVu') ?? doc.getElementsByTagName('HHDVu');

  const items = parseTT78Lines(hhdvus);
  const description = items[0]?.description ?? null;

  // vatRate: chuẩn TT78 lưu dạng % (8, 10, ...) hoặc decimal (0.1)
  let vatRate: number | null = null;
  if (vatRateRaw) {
    const n = toNum(vatRateRaw);
    vatRate = n > 1 ? n / 100 : n; // normalize về dạng decimal
  }

  const { lookupCode, providerLink } = extractLookupInfo(doc, sellerTaxCode);
  const relatedInfo = extractRelatedInvoiceInfo(doc, [
    description,
    ...items.map((item) => item.description),
  ]);

  return {
    invoiceNo,
    serialNo,
    invoiceDate: normalizeDate(dateRaw),
    sellerName,
    sellerTaxCode,
    sellerAddress,
    sellerBank,
    buyerName,
    buyerPersonalName,
    buyerCccd,
    buyerTaxCode,
    buyerAddress,
    description,
    preVatAmount: toNum(preVatRaw),
    vatRate,
    vatAmount: toNum(vatAmtRaw),
    discountAmount: toNum(discountRaw),
    totalAmount: toNum(totalRaw),
    lookupCode,
    providerLink,
    rawSource: 'TT78',
    items,
    relatedInvoiceNo: relatedInfo.relatedInvoiceNo,
    relatedSerialNo: relatedInfo.relatedSerialNo,
    relatedInvoiceDate: relatedInfo.relatedInvoiceDate,
    relatedNote: relatedInfo.relatedNote,
  };
}

// ---------------------------------------------------------------------------
// Strategy 2: SINVOICE_V2 — Viettel với namespace prefix (inv:HDon)
// ---------------------------------------------------------------------------
function parseSInvoiceV2(doc: Document): ParsedVietnamInvoice | null {
  // Namespace prefix stripped khi parse — getElementsByTagName hoạt động với local name
  // Detect bằng cách tìm namespace attribute hoặc prefix trong outerHTML
  const root = doc.documentElement;
  const hasNs =
    root.namespaceURI?.includes('einvoice') ||
    root.tagName.includes(':') ||
    !!doc.getElementsByTagName('inv:HDon')[0];

  if (!hasNs) {
    // Vẫn thử — một số SInvoice không có namespace rõ ràng
    const ttchung = doc.getElementsByTagName('TTChung')[0];
    if (!ttchung) return null;
  }

  // Logic tương tự TT78 — các tag giống nhau
  const result = parseTT78(doc);
  if (result) return { ...result, rawSource: 'SINVOICE_V2' };
  return null;
}

// ---------------------------------------------------------------------------
// Strategy 3: VINFAST / Latin format
// Tag: <Invoice> / <InvoiceNumber> / <SellerName>
// ---------------------------------------------------------------------------
function parseVinfast(doc: Document): ParsedVietnamInvoice | null {
  const invoiceEl =
    doc.getElementsByTagName('Invoice')[0] ??
    doc.getElementsByTagName('INVOICE')[0] ??
    doc.getElementsByTagName('invoice')[0];

  const root = invoiceEl ?? doc.documentElement;

  const invoiceNo =
    getTextIn(
      root,
      'InvoiceNumber',
      'invoiceNumber',
      'invoice_number',
      'InvoiceNo',
    ) ??
    getText(doc, 'InvoiceNumber', 'InvoiceNo') ??
    null;

  if (!invoiceNo) return null;

  const dateRaw =
    getTextIn(
      root,
      'InvoiceDate',
      'invoiceDate',
      'invoice_date',
      'IssueDate',
    ) ??
    getText(doc, 'InvoiceDate', 'IssueDate') ??
    null;

  const sellerName =
    getTextIn(
      root,
      'SellerName',
      'sellerName',
      'seller_name',
      'ProviderName',
    ) ?? null;
  const sellerTaxCode =
    getTextIn(
      root,
      'SellerTaxCode',
      'sellerTaxCode',
      'seller_tax_code',
      'SellerTIN',
    ) ?? null;
  const sellerAddress =
    getTextIn(root, 'SellerAddress', 'sellerAddress', 'seller_address') ?? null;
  const sellerBank =
    getTextIn(root, 'SellerBankAccount', 'sellerBank', 'SellerBankNo') ?? null;

  const buyerName =
    getTextIn(root, 'BuyerName', 'buyerName', 'buyer_name', 'CustomerName') ??
    null;
  const buyerTaxCode =
    getTextIn(
      root,
      'BuyerTaxCode',
      'buyerTaxCode',
      'buyer_tax_code',
      'BuyerTIN',
    ) ?? null;
  const buyerAddress =
    getTextIn(root, 'BuyerAddress', 'buyerAddress', 'buyer_address') ?? null;

  const preVatRaw =
    getTextIn(
      root,
      'AmountBeforeTax',
      'SubTotal',
      'PreTaxAmount',
      'TotalBeforeVAT',
    ) ?? null;
  const vatRateRaw = getTextIn(root, 'VATRate', 'TaxRate', 'vatRate') ?? null;
  const vatAmtRaw =
    getTextIn(root, 'VATAmount', 'TaxAmount', 'vatAmount') ?? null;
  const totalRaw =
    getTextIn(
      root,
      'TotalAmount',
      'GrandTotal',
      'AmountAfterTax',
      'TotalPayment',
    ) ?? null;
  const discountRaw = getTextIn(root, 'DiscountAmount', 'Discount') ?? null;
  const description =
    getTextIn(root, 'Description', 'ItemDescription', 'GoodName') ?? null;

  const items = parseGenericLines(root);

  let vatRate: number | null = null;
  if (vatRateRaw) {
    const n = toNum(vatRateRaw);
    vatRate = n > 1 ? n / 100 : n;
  }

  const { lookupCode, providerLink } = extractLookupInfo(doc, sellerTaxCode);
  const relatedInfo = extractRelatedInvoiceInfo(doc, [
    description,
    ...items.map((item) => item.description),
  ]);

  return {
    invoiceNo,
    serialNo: getTextIn(root, 'SerialNo', 'serialNo', 'Series') ?? null,
    invoiceDate: normalizeDate(dateRaw),
    sellerName,
    sellerTaxCode,
    sellerAddress,
    sellerBank,
    buyerName,
    buyerPersonalName: null,
    buyerCccd: null,
    buyerTaxCode,
    buyerAddress,
    description,
    preVatAmount: toNum(preVatRaw),
    vatRate,
    vatAmount: toNum(vatAmtRaw),
    discountAmount: toNum(discountRaw),
    totalAmount: toNum(totalRaw),
    lookupCode,
    providerLink,
    rawSource: 'VINFAST',
    items,
    relatedInvoiceNo: relatedInfo.relatedInvoiceNo,
    relatedSerialNo: relatedInfo.relatedSerialNo,
    relatedInvoiceDate: relatedInfo.relatedInvoiceDate,
    relatedNote: relatedInfo.relatedNote,
  };
}

// ---------------------------------------------------------------------------
// Strategy 4: GENERIC fallback — heuristic scan
// ---------------------------------------------------------------------------
const SELLER_NAME_TAGS = [
  'seller_name',
  'SellerName',
  'NBanTen',
  'NguoiBan',
  'supplier',
  'Supplier',
];
const BUYER_NAME_TAGS = [
  'buyer_name',
  'BuyerName',
  'NMuaTen',
  'NguoiMua',
  'customer',
  'Customer',
];
const INVOICE_NO_TAGS = [
  'invoice_no',
  'InvoiceNo',
  'SoHoaDon',
  'SHDon',
  'documentNo',
  'document_no',
];
const TOTAL_TAGS = [
  'total_amount',
  'TotalAmount',
  'TongTien',
  'ThanhToan',
  'tong_tien',
];
const DATE_TAGS = [
  'invoice_date',
  'InvoiceDate',
  'NgayHoaDon',
  'NLap',
  'issue_date',
];

function parseGeneric(doc: Document): ParsedVietnamInvoice | null {
  const invoiceNo = getText(doc, ...INVOICE_NO_TAGS);
  if (!invoiceNo) return null;

  const desc = getText(doc, 'description', 'Description', 'DienGiai') ?? null;
  const relatedInfo = extractRelatedInvoiceInfo(doc, [desc]);

  return {
    invoiceNo,
    serialNo: getText(doc, 'serial_no', 'SerialNo', 'KyHieu') ?? null,
    invoiceDate: normalizeDate(getText(doc, ...DATE_TAGS)),
    sellerName: getText(doc, ...SELLER_NAME_TAGS) ?? null,
    sellerTaxCode:
      getText(doc, 'seller_tax_code', 'SellerTaxCode', 'MaSoThueNBan') ?? null,
    sellerAddress: getText(doc, 'seller_address', 'SellerAddress') ?? null,
    sellerBank: getText(doc, 'seller_bank', 'SellerBank') ?? null,
    buyerName: getText(doc, ...BUYER_NAME_TAGS) ?? null,
    buyerPersonalName: null,
    buyerCccd: null,
    buyerTaxCode:
      getText(doc, 'buyer_tax_code', 'BuyerTaxCode', 'MaSoThueNMua') ?? null,
    buyerAddress: getText(doc, 'buyer_address', 'BuyerAddress') ?? null,
    description: desc,
    preVatAmount: toNum(
      getText(doc, 'pre_vat_amount', 'PreVatAmount', 'TruocVat'),
    ),
    vatRate: null,
    vatAmount: toNum(getText(doc, 'vat_amount', 'VatAmount', 'TienThue')),
    discountAmount: toNum(getText(doc, 'discount_amount', 'DiscountAmount')),
    totalAmount: toNum(getText(doc, ...TOTAL_TAGS)),
    lookupCode: null,
    providerLink: null,
    rawSource: 'GENERIC',
    items: [],
    relatedInvoiceNo: relatedInfo.relatedInvoiceNo,
    relatedSerialNo: relatedInfo.relatedSerialNo,
    relatedInvoiceDate: relatedInfo.relatedInvoiceDate,
    relatedNote: relatedInfo.relatedNote,
  };
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Parse XML hóa đơn điện tử — thử lần lượt các strategy.
 * Throw XmlParseError nếu không strategy nào thành công.
 */
export function parseVietnamInvoiceXml(
  xmlString: string,
): ParsedVietnamInvoice {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DOMParser } = require('@xmldom/xmldom') as {
    DOMParser: new () => {
      parseFromString(xml: string, mimeType: string): Document;
    };
  };

  let doc: Document;
  try {
    const parser = new DOMParser();

    doc = parser.parseFromString(xmlString, 'text/xml') as any as Document;

    // Kiểm tra lỗi parse cơ bản
    const parseError = doc.getElementsByTagName('parsererror')[0];
    if (parseError) {
      throw new XmlParseError(
        `XML không hợp lệ: ${parseError.textContent?.slice(0, 200)}`,
      );
    }
  } catch (e) {
    if (e instanceof XmlParseError) throw e;
    throw new XmlParseError(`Không thể đọc file XML: ${(e as Error).message}`);
  }

  // Thử từng strategy
  const strategies: Array<
    [string, (d: Document) => ParsedVietnamInvoice | null]
  > = [
    ['TT78', parseTT78],
    ['SINVOICE_V2', parseSInvoiceV2],
    ['VINFAST', parseVinfast],
    ['GENERIC', parseGeneric],
  ];

  for (const [name, fn] of strategies) {
    try {
      const result = fn(doc);
      if (result) {
        if (result.invoiceNo) {
          result.invoiceNo = result.invoiceNo.replace(/^0+/, '');
          if (result.invoiceNo === '') result.invoiceNo = '0';
        }
        return result;
      }
    } catch {
      // Strategy lỗi → thử tiếp
    }
  }

  throw new XmlParseError(
    `Không nhận dạng được định dạng XML hóa đơn. Đã thử: ${strategies.map(([n]) => n).join(', ')}`,
  );
}
