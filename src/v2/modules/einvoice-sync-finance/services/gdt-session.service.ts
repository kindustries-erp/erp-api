import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { sleep } from '@/common/utils/delay.util';
import { encryptText, safeDecrypt } from '@/common/utils/encrypt.util';
import {
  authenticateGdtWithSession,
  fetchGdtCaptchaWithSession,
  GdtCookieJar,
  GdtCronStateHelper,
  GdtPortalClient,
  GdtSession,
  GdtSessionPort,
  GdtTokenExpiredError,
} from '@/v2/core/engines/einvoice-gdt';

import {
  collectProfileTaxCodes,
  isGdtLoginAuthError,
  normalizeTaxCode,
} from '../helpers/gdt-taxpayer.helper';

/** Mã lỗi khi không có phiên dùng được (chưa lưu token, đăng nhập lại thất bại). */
export const GDT_TOKEN_REQUIRED = 'token is required';
export const GDT_TOKEN_EXPIRED = 'GDT_TOKEN_EXPIRED';

export interface GdtPortalCredentials {
  token: string;
  cookies: string;
  username: string;
  password?: string;
}

/**
 * Phiên Cổng Thuế dùng chung cho đồng bộ V2 và route portal của V1:
 * đọc/lưu token trong `company_profile` (mật khẩu mã hóa), đăng nhập bằng captcha,
 * tự đăng nhập lại (một lần dùng chung khi nhiều lời gọi đồng thời) và kiểm đúng doanh nghiệp.
 */
@Injectable()
export class GdtSessionService implements GdtSessionPort {
  private readonly logger = new Logger(GdtSessionService.name);
  private readonly jar = new GdtCookieJar();
  private reloginInFlight: Promise<GdtSession | null> | null = null;
  readonly client: GdtPortalClient;

  constructor(
    @InjectRepository(CompanyProfile)
    private readonly profileRepo: Repository<CompanyProfile>,
  ) {
    this.client = new GdtPortalClient(this);
  }

  private findProfile(): Promise<CompanyProfile | null> {
    return this.profileRepo.findOne({
      where: {},
      order: { created_at: 'ASC' },
    });
  }

  /**
   * Trạng thái cấu hình cho UI: không trả token/cookie/mật khẩu thô.
   * Mật khẩu đã lưu nhưng không giải mã được thì coi như chưa lưu, để form bắt nhập lại.
   */
  async getPublicConfig() {
    const profile = await this.findProfile();
    return {
      hasToken: Boolean(profile?.gdt_portal_token),
      hasCookies: Boolean(profile?.gdt_portal_cookies),
      username: profile?.gdt_portal_username || profile?.tax_code || '',
      hasPassword: Boolean(safeDecrypt(profile?.gdt_portal_password)),
    };
  }

  async getCredentials(): Promise<GdtPortalCredentials> {
    const profile = await this.findProfile();
    return {
      token: profile?.gdt_portal_token || '',
      cookies: profile?.gdt_portal_cookies || '',
      username: profile?.gdt_portal_username || profile?.tax_code || '',
      password: safeDecrypt(profile?.gdt_portal_password) || undefined,
    };
  }

  async saveCredentials(
    token: string,
    cookies?: string,
    username?: string,
    password?: string,
  ): Promise<void> {
    let profile = await this.findProfile();
    const encryptedPassword =
      password !== undefined
        ? password
          ? encryptText(password)
          : ''
        : undefined;

    if (!profile) {
      profile = this.profileRepo.create({
        company_name: 'Your Company Name',
        gdt_portal_token: token,
        gdt_portal_cookies: cookies,
        gdt_portal_username: username,
        gdt_portal_password: encryptedPassword,
      });
    } else {
      profile.gdt_portal_token = token;
      if (cookies !== undefined) profile.gdt_portal_cookies = cookies;
      if (username !== undefined) profile.gdt_portal_username = username;
      if (encryptedPassword !== undefined) {
        profile.gdt_portal_password = encryptedPassword;
      }
    }
    await this.profileRepo.save(profile);
    GdtCronStateHelper.resume();
  }

  async getCaptcha(): Promise<{ content: string; key: string; text: string }> {
    try {
      const res = await fetchGdtCaptchaWithSession(this.jar);
      return { content: res.content, key: res.key, text: res.text };
    } catch (err: any) {
      this.logger.error(`Lỗi khi lấy captcha từ GDT: ${err?.message}`);
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        err?.message ||
          'Không thể kết nối đến máy chủ Cổng thuế để lấy Captcha',
      );
    }
  }

  /**
   * Mật khẩu dùng để đăng nhập: bản người dùng nhập, hoặc bản đã lưu khi để trống và đúng tài khoản
   * đã lưu. Không có thì báo lỗi, không gọi Cổng (tránh đăng nhập sai làm khóa tài khoản).
   */
  private async resolveLoginPassword(
    username: string,
    password?: string,
  ): Promise<string> {
    if (password) return password;
    const saved = await this.getCredentials();
    if (saved.password && saved.username.trim() === username.trim())
      return saved.password;
    throw new BadRequestException(
      'Chưa có mật khẩu đã lưu cho tài khoản này, vui lòng nhập mật khẩu Cổng Thuế',
    );
  }

  async loginWithCaptcha(dto: {
    username: string;
    password?: string;
    cvalue: string;
    ckey: string;
  }): Promise<{ success: boolean; token: string; message: string }> {
    const { username, password, cvalue, ckey } = dto;
    if (!username || !cvalue || !ckey) {
      throw new BadRequestException(
        'Tài khoản, mã Captcha và captcha key là bắt buộc',
      );
    }
    const loginPassword = await this.resolveLoginPassword(username, password);
    try {
      const auth = await authenticateGdtWithSession({
        username,
        password: loginPassword,
        cvalue,
        ckey,
        jar: this.jar,
      });
      // Để trống thì giữ nguyên mật khẩu đã lưu, không ghi đè bằng rỗng.
      await this.saveCredentials(
        auth.token,
        auth.cookies,
        username,
        password || undefined,
      );
      return {
        success: true,
        token: auth.token,
        message: 'Đăng nhập Cổng Thuế thành công!',
      };
    } catch (err: any) {
      this.logger.error(`Lỗi khi đăng nhập GDT portal: ${err?.message}`);
      if (err?.status === 401 || err?.status === 403) {
        throw new UnauthorizedException(
          `Đăng nhập Cổng Thuế thất bại (HTTP ${err.status}): ${err.message}. Sai tài khoản/mật khẩu hoặc tài khoản bị khóa.`,
        );
      }
      if (
        err instanceof BadRequestException ||
        err instanceof UnauthorizedException
      ) {
        throw err;
      }
      throw new BadRequestException(
        err?.message || 'Không thể kết nối đến máy chủ Cổng thuế',
      );
    }
  }

  isTokenValid(token: string, cookies?: string): Promise<boolean> {
    return this.client.isTokenValid({ token, cookies });
  }

  /** `GdtSessionPort`: client gọi khi token hết hạn giữa lượt. */
  relogin(): Promise<GdtSession | null> {
    return this.autoRelogin();
  }

  /**
   * Đăng nhập lại bằng tài khoản đã lưu. Đang tạm dừng vì sai mật khẩu thì không thử.
   * Lỗi xác thực dừng ngay và tạm dừng cron (tránh khóa tài khoản GDT).
   */
  autoRelogin(
    maxRetries = 3,
    retryDelayMs = 60000,
  ): Promise<GdtSession | null> {
    if (GdtCronStateHelper.isPaused()) {
      this.logger.warn(
        'Đang tạm dừng đăng nhập Cổng Thuế do sai mật khẩu, không thử lại.',
      );
      return Promise.resolve(null);
    }
    if (!this.reloginInFlight) {
      this.reloginInFlight = this.runRelogin(maxRetries, retryDelayMs).finally(
        () => {
          this.reloginInFlight = null;
        },
      );
    }
    return this.reloginInFlight;
  }

  private async runRelogin(
    maxRetries: number,
    retryDelayMs: number,
  ): Promise<GdtSession | null> {
    const config = await this.getCredentials();
    if (!config.username || !config.password) {
      this.logger.warn(
        'Không thể tự đăng nhập Cổng Thuế: chưa lưu tài khoản/mật khẩu, hoặc mật khẩu đã lưu không giải mã được (khóa mã hóa đã đổi). Cần nhập lại mật khẩu Cổng Thuế.',
      );
      return null;
    }

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const captcha = await this.getCaptcha();
        if (!captcha?.text || !captcha?.key) {
          this.logger.warn(`Không giải được captcha ở lần ${attempt}.`);
          continue;
        }
        const login = await this.loginWithCaptcha({
          username: config.username,
          password: config.password,
          cvalue: captcha.text,
          ckey: captcha.key,
        });
        if (login?.success && login.token) {
          this.logger.log(
            `Tự đăng nhập Cổng Thuế thành công ở lần ${attempt}.`,
          );
          const fresh = await this.getCredentials();
          return { token: login.token, cookies: fresh.cookies || undefined };
        }
      } catch (err: any) {
        this.logger.warn(
          `Tự đăng nhập lần ${attempt} thất bại: ${err?.message || err}`,
        );
        if (isGdtLoginAuthError(err)) {
          GdtCronStateHelper.pauseDueToAuthError();
          this.logger.error(
            'Cổng Thuế báo lỗi xác thực, dừng thử lại để tránh khóa tài khoản.',
          );
          return null;
        }
        if (attempt < maxRetries) await sleep(retryDelayMs);
      }
    }
    this.logger.error(
      `Cả ${maxRetries} lần tự đăng nhập Cổng Thuế đều thất bại.`,
    );
    return null;
  }

  /** Token của Cổng phải thuộc đúng MST doanh nghiệp trong `company_profile`. */
  async validateTaxpayer(session: GdtSession): Promise<void> {
    const profile = await this.findProfile();
    const expected = normalizeTaxCode(profile?.tax_code);
    if (!expected)
      throw new BadRequestException('GDT_COMPANY_TAX_CODE_NOT_CONFIGURED');

    let taxpayer: any;
    try {
      taxpayer = await this.client.fetchTaxpayerProfile(session);
    } catch (err) {
      if (err instanceof GdtTokenExpiredError) throw err;
      throw new BadRequestException('GDT_PROFILE_FETCH_FAILED');
    }
    const actual = collectProfileTaxCodes(taxpayer);
    if (actual.length === 0)
      throw new BadRequestException('GDT_PROFILE_MISSING_TAX_CODE');
    if (!actual.includes(expected)) {
      this.logger.warn(
        `GDT taxpayer mismatch. expected=${expected} actual=${actual.join(',')}`,
      );
      throw new BadRequestException('GDT_TAXPAYER_MISMATCH');
    }
  }

  /**
   * Phiên dùng được cho một lượt đồng bộ: token truyền vào, hoặc token đã lưu, hoặc đăng nhập lại.
   * Token hết hạn khi kiểm hồ sơ thì đăng nhập lại một lần.
   */
  async ensureSession(
    input: { token?: string; cookies?: string } = {},
  ): Promise<GdtSession> {
    let token = input.token?.trim() || '';
    let cookies = input.cookies?.trim() || undefined;
    if (!token) {
      const config = await this.getCredentials();
      token = config.token;
      cookies = cookies || config.cookies || undefined;
    }
    let session: GdtSession | null = token ? { token, cookies } : null;
    if (!session) {
      session = await this.autoRelogin();
      if (!session) throw new BadRequestException(GDT_TOKEN_REQUIRED);
    }

    try {
      await this.validateTaxpayer(session);
    } catch (err) {
      if (!(err instanceof GdtTokenExpiredError)) throw err;
      this.logger.warn('Token GDT hết hạn khi kiểm hồ sơ, đăng nhập lại...');
      session = await this.autoRelogin();
      if (!session) throw new BadRequestException(GDT_TOKEN_EXPIRED);
      await this.validateTaxpayer(session);
    }
    return session;
  }
}
