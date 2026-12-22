/** Chuẩn hóa MST để so sánh: bỏ ký tự không phải chữ/số, viết hoa. */
export function normalizeTaxCode(value?: string | null): string | null {
  if (!value) return null;
  const normalized = String(value)
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase();
  return normalized || null;
}

/** Mọi MST mà hồ sơ người nộp thuế của Cổng gắn với token (MST chính, nhóm, danh sách TT86). */
export function collectProfileTaxCodes(profile: any): string[] {
  const bag = new Set<string>();
  const add = (value?: string | null) => {
    const normalized = normalizeTaxCode(value);
    if (normalized) bag.add(normalized);
  };

  add(profile?.username);
  add(profile?.id);
  add(profile?.groupId);
  add(profile?.tinInfoTT86?.mst);
  add(profile?.tinInfoTT86?.mstUTien);

  const groupIds = profile?.groupIds;
  if (typeof groupIds === 'string') {
    groupIds
      .split(/[;,\s]+/)
      .filter(Boolean)
      .forEach((s) => add(s));
  }
  if (Array.isArray(groupIds)) {
    groupIds.forEach((s: string | number | null) =>
      add(s == null ? null : String(s)),
    );
  }
  if (Array.isArray(profile?.tinInfoTT86?.dsMst)) {
    profile.tinInfoTT86.dsMst.forEach((s: string | number | null) =>
      add(s == null ? null : String(s)),
    );
  }
  return [...bag];
}

/** Lỗi đăng nhập do sai tài khoản/mật khẩu: không thử lại để tránh khóa tài khoản GDT. */
export function isGdtLoginAuthError(err: any): boolean {
  if (err?.status === 401 || err?.status === 403) return true;
  if (err?.name === 'UnauthorizedException') return true;
  const message = String(err?.message ?? '').toLowerCase();
  return [
    '401',
    '403',
    'mật khẩu',
    'tài khoản',
    'password',
    'credentials',
    'gdt_auth_failed',
  ].some((needle) => message.includes(needle));
}
