import { encryptText } from '@/common/utils/encrypt.util';
import * as gdtEngine from '@/v2/core/engines/einvoice-gdt';

import { GDT_TOKEN_REQUIRED, GdtSessionService } from './gdt-session.service';

jest.mock('@/v2/core/engines/einvoice-gdt', () => ({
  ...jest.requireActual('@/v2/core/engines/einvoice-gdt'),
  fetchGdtCaptchaWithSession: jest.fn(),
  authenticateGdtWithSession: jest.fn(),
}));

const captcha = gdtEngine.fetchGdtCaptchaWithSession as jest.Mock;
const authenticate = gdtEngine.authenticateGdtWithSession as jest.Mock;

const setup = (password: string | null) => {
  const profile = {
    tax_code: '0100000000',
    gdt_portal_username: '0100000000',
    gdt_portal_password: password,
  };
  const repo = {
    findOne: jest.fn().mockResolvedValue(profile),
    save: jest.fn().mockResolvedValue(profile),
  };
  return new GdtSessionService(repo as never);
};

/** Đúng dạng `enc:` nhưng độ dài không tròn khối AES nên luôn giải mã lỗi. */
const UNREADABLE = `enc:${'00'.repeat(16)}:${'00'.repeat(15)}`;

describe('GdtSessionService: mật khẩu đã lưu', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.GDT_ENCRYPT_SECRET = 'unit-test-gdt-secret';
    gdtEngine.GdtCronStateHelper.resetStateForTest();
    captcha
      .mockReset()
      .mockResolvedValue({ content: '', key: 'k', text: 'AB' });
    authenticate.mockReset().mockResolvedValue({ token: 't', cookies: 'c' });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('giải mã được: hasPassword = true và tự đăng nhập bằng mật khẩu thật', async () => {
    const service = setup(encryptText('mat-khau'));

    expect((await service.getPublicConfig()).hasPassword).toBe(true);
    expect(await service.autoRelogin(1, 0)).toMatchObject({ token: 't' });
    expect(authenticate).toHaveBeenCalledWith(
      expect.objectContaining({ password: 'mat-khau' }),
    );
  });

  it('không giải mã được: hasPassword = false, không gọi Cổng Thuế, không tạm dừng cron', async () => {
    const service = setup(UNREADABLE);

    expect((await service.getPublicConfig()).hasPassword).toBe(false);
    expect((await service.getCredentials()).password).toBeUndefined();
    expect(await service.autoRelogin(1, 0)).toBeNull();
    expect(captcha).not.toHaveBeenCalled();
    expect(authenticate).not.toHaveBeenCalled();
    expect(gdtEngine.GdtCronStateHelper.isPaused()).toBe(false);
    await expect(service.ensureSession()).rejects.toThrow(GDT_TOKEN_REQUIRED);
  });
});
