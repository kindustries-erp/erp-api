import { normalizeVietnamese } from '@/v2/core/platform/base';

/** Số ngày lệch tối đa giữa phiếu và dòng tiền để coi là khớp tốt. */
export const MANAGEMENT_MATCH_DAYS = 3;

/** Lệch tiền tối đa khi so khớp (VND), cùng ngưỡng với lệnh gắn. */
const EPS = 0.5;

const alnum = (sql: string) =>
  `upper(regexp_replace(coalesce(${sql}, ''), '[^a-zA-Z0-9]', '', 'g'))`;

/**
 * Tổng các phiếu garage KHÁC phiếu `ownId` (chưa hủy, chưa xóa; null = mọi phiếu) đang gắn dòng `m`.
 * Cùng cách tính với `LOCK_MANAGEMENT_FOR_GARAGE_SQL`.
 */
const remainingSql = (ownId: string) => `(coalesce(m.amount, 0) - coalesce((
    SELECT sum(g.amount) FROM cashflow_vouchers_garage g
     WHERE g.cashflow_management_id = m.id AND g.id IS DISTINCT FROM ${ownId}
       AND g.is_deleted = false AND g.status <> 'CANCELLED'), 0))`;

const LINE_COLUMNS = `m.id, m.voucher_code AS "voucherCode", m.source_type AS "sourceType",
       to_char(m.trans_date, 'YYYY-MM-DD') AS "transDate", coalesce(m.amount, 0)::float8 AS amount,
       coalesce(nullif(trim(m.correspondent_name), ''), nullif(trim(m.partner_name), '')) AS "correspondentName",
       m.description, m.bank_account_id AS "bankAccountId"`;

/** Dòng tiền $2 mà phiếu $1 đang gắn. */
export const LINKED_MANAGEMENT_LINE_SQL = `
SELECT ${LINE_COLUMNS}, ${remainingSql('$1::uuid')}::float8 AS "remainingAmount"
  FROM cashflow_vouchers_management m
 WHERE m.id = $2::uuid AND m.is_deleted = false`;

/** Phiếu đã lưu: $1 là id phiếu. */
const SAVED_VOUCHER = `
  SELECT id, voucher_type, amount, trans_date::date AS trans_date, payment_method,
         ${alnum('license_plate')} AS plate, ${alnum('voucher_code')} AS code
    FROM cashflow_vouchers_garage WHERE id = $1::uuid`;

/** Phiếu đang soạn: $1 là JSON `ManagementDraftVoucher`; `id` có khi đang sửa phiếu đã lưu. */
const DRAFT_VOUCHER = `
  SELECT d.id, d.voucher_type, coalesce(d.amount, 0) AS amount, d.trans_date, d.payment_method,
         ${alnum('d.license_plate')} AS plate,
         ${alnum('(SELECT s.voucher_code FROM cashflow_vouchers_garage s WHERE s.id = d.id)')} AS code
    FROM jsonb_to_record($1::jsonb) AS d(id uuid, voucher_type text, amount numeric, trans_date date,
         payment_method text, license_plate text)`;

/**
 * Dòng tiền cùng chiều với phiếu trong `voucher`. $2 chi nhánh (null = mọi chi nhánh; dòng chưa có chi nhánh vẫn hiện,
 * như lệnh gắn), $3 nguồn được xem. Hình thức thanh toán chỉ quyết định "khớp tốt", không ẩn dòng.
 */
const linesCte = (voucher: string) => `
WITH v AS (${voucher}
), lines AS (
  SELECT ${LINE_COLUMNS}, m.cashflow_purpose, ${remainingSql('v.id')} AS remaining,
         abs(m.trans_date::date - v.trans_date) AS day_gap,
         v.amount AS voucher_amount, v.payment_method,
         ((length(v.plate) >= 5 AND strpos(${alnum('m.description')}, v.plate) > 0)
           OR (v.code <> '' AND strpos(${alnum('m.description')}, v.code) > 0)) AS mentions
    FROM cashflow_vouchers_management m
    JOIN v ON v.voucher_type = m.voucher_type
   WHERE m.is_deleted = false AND m.source_type = ANY($3::text[])
     AND ($2::uuid IS NULL OR m.branch_id = $2::uuid OR $2::uuid = ANY(m.branch_ids)
          OR (m.branch_id IS NULL AND coalesce(cardinality(m.branch_ids), 0) = 0))
), ranked AS (
  SELECT l.*, l.remaining > ${EPS} AND l.remaining >= l.voucher_amount - ${EPS} AS selectable,
         (l.voucher_amount > 0 AND abs(l.remaining - l.voucher_amount) < ${EPS}
           AND l.day_gap <= ${MANAGEMENT_MATCH_DAYS}
           AND coalesce(l.cashflow_purpose, '') <> 'INTERNAL_TRANSFER'
           AND CASE WHEN l.payment_method ILIKE 'Tiền mặt%' THEN l."sourceType" = 'CASH'
                    WHEN l.payment_method ILIKE 'Chuyển khoản%' THEN l."sourceType" = 'BANK'
                    ELSE true END) AS is_match
    FROM lines l
)`;

/** Số dòng khớp tốt của phiếu $1. */
export const COUNT_MANAGEMENT_MATCHES_SQL = `${linesCte(SAVED_VOUCHER)}
SELECT count(*)::int AS count FROM ranked WHERE is_match`;

/** Bản SQL của `normalizeVietnamese`: bỏ dấu, chữ thường, ký tự đặc biệt thành một khoảng trắng. */
const fold = (sql: string) =>
  `regexp_replace(lower(translate(regexp_replace(normalize(${sql}, NFD), '[\\u0300-\\u036f]', '', 'g'),
    'đĐ', 'dd')), '[^a-z0-9]+', ' ', 'g')`;

const TEXT = `concat_ws(' ', r."voucherCode", r."correspondentName", r.description)`;

/**
 * $4 từ khóa không dấu (rỗng = bỏ lọc), $5 số tiền, $6 biển số hoặc mã viết liền; $5, $6 rỗng = bỏ.
 */
const SEARCH = `($4 = '' OR strpos(${fold(TEXT)}, $4) > 0
        OR ($5 <> '' AND round(r.amount)::bigint::text = $5)
        OR ($6 <> '' AND strpos(${alnum(TEXT)}, $6) > 0))`;

const countSql = (voucher: string) => `${linesCte(voucher)}
SELECT count(*)::int AS count FROM ranked r WHERE ${SEARCH}`;

/** Phiếu đang soạn chưa có ngày thì is_match là NULL: coi như chưa khớp, để dòng đúng tiền vẫn lên trước. Khớp tốt trước, rồi dòng còn đủ tiền, còn đúng số tiền phiếu, có biển số hoặc mã phiếu trong nội dung, gần ngày. $7 limit, $8 offset. */
const candidatesSql = (voucher: string) => `${linesCte(voucher)}
SELECT r.id, r."voucherCode", r."sourceType", r."transDate", r.amount, r."correspondentName", r.description,
       r."bankAccountId", r.remaining::float8 AS "remainingAmount", r.selectable, r.is_match AS "isMatch"
  FROM ranked r
 WHERE ${SEARCH}
 ORDER BY (r.is_match IS TRUE) DESC, r.selectable DESC,
          (abs(r.remaining - r.voucher_amount) < ${EPS}) DESC, r.mentions DESC NULLS LAST,
          r.day_gap NULLS LAST, r."voucherCode", r.id
 LIMIT $7 OFFSET $8`;

export const COUNT_MANAGEMENT_CANDIDATES_SQL = countSql(SAVED_VOUCHER);
export const MANAGEMENT_CANDIDATES_SQL = candidatesSql(SAVED_VOUCHER);
/** Như hai câu trên nhưng $1 là JSON phiếu đang soạn. */
export const COUNT_DRAFT_CANDIDATES_SQL = countSql(DRAFT_VOUCHER);
export const DRAFT_CANDIDATES_SQL = candidatesSql(DRAFT_VOUCHER);

/** Từ khóa ngắn hơn thì không so viết liền, tránh khớp nhầm giữa hai từ cạnh nhau. */
const MIN_CODE_LENGTH = 5;

/**
 * Từ khóa → tham số $4, $5, $6. Số tiền gõ có dấu chấm, phẩy, khoảng trắng hoặc "đ" vẫn nhận. Từ khóa
 * có cả chữ và số (biển số, mã) thì so thêm dạng viết liền: "51A99999" khớp "51A-999.99".
 */
export function managementSearchParams(
  search?: string,
): [string, string, string] {
  const amount = (search ?? '').toLowerCase().replace(/[\s.,đ]/g, '');
  const text = normalizeVietnamese(search);
  const code = text.replace(/ /g, '').toUpperCase();
  const isCode =
    code.length >= MIN_CODE_LENGTH && /\d/.test(code) && /[A-Z]/.test(code);
  const isAmount = /^\d+$/.test(amount);
  return [text, isAmount ? amount : '', isCode && !isAmount ? code : ''];
}
