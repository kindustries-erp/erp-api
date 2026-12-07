/** Route gốc của module (route v2: `api/v2/<tên thư mục module>`). */
export const CUSTOMER_CARE_ROUTE = 'api/v2/customer-care-garage';

/** Đường webhook Zalo (công khai, kiểm chữ ký). `main.ts` giữ body thô cho đúng đường này. */
export const ZALO_WEBHOOK_PATH = `/${CUSTOMER_CARE_ROUTE}/zalo/webhook`;
