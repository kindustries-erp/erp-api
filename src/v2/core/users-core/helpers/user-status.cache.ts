/**
 * Cache ngắn trạng thái tài khoản cho bước xác thực mỗi request (`JwtStrategy`).
 * Giới hạn số lần đọc DB; khi tài khoản đổi trạng thái thì `invalidate` để có hiệu lực ngay trong tiến trình này,
 * các tiến trình khác nhận trạng thái mới sau tối đa `ttlMs`.
 */
export const USER_STATUS_CACHE_TTL_MS = 30_000;

interface Entry {
  /** `null`: không tìm thấy tài khoản (đã xóa) */
  status: string | null;
  expiresAt: number;
}

export class UserStatusCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly ttlMs = USER_STATUS_CACHE_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** `undefined`: chưa có hoặc đã hết hạn, cần đọc DB */
  get(userId: string): string | null | undefined {
    const entry = this.entries.get(userId);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(userId);
      return undefined;
    }
    return entry.status;
  }

  set(userId: string, status: string | null): void {
    this.entries.set(userId, { status, expiresAt: this.now() + this.ttlMs });
  }

  invalidate(userId: string): void {
    this.entries.delete(userId);
  }

  clear(): void {
    this.entries.clear();
  }
}

/** Một cache dùng chung trong tiến trình: strategy đọc, các luồng đổi trạng thái tài khoản xóa mục. */
export const userStatusCache = new UserStatusCache();
