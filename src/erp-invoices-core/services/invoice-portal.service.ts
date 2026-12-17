import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Subject } from 'rxjs';

import { ErpInvoice } from '../entities/erp_invoice.entity';
import { CompanyProfile } from '../../company-profile/entities/company-profile.entity';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { PortalFetchDto } from '../dto/portal-invoice.dto';
import { R2Service } from '../../r2/r2.service';
import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox';
import { InvoiceLifecycleService } from './invoice-lifecycle.service';
import { InvoiceBranchService } from './invoice-branch.service';
import { readBranchIds } from '../../common/utils/branch-ids.util';
import { VinfastPartsService } from '../../vinfast-parts/vinfast-parts.service';
import { GdtCronStateHelper } from '../helpers/gdt-cron-state.helper';
import { formatInvoiceProgressRef } from '../helpers/invoice-progress-ref.helper';
import {
  fetchWithRetry,
  GdtNonJsonResponseError,
  GdtTokenExpiredError,
  parseGdtJson,
  resolvePortalVatRate,
  parsePortalIsoDate,
  buildInvoiceR2Key,
  extractXmlFromBuffer,
} from '../helpers/invoice-gdt.helper';
import {
  buildDateWindows,
  GDT_WINDOW_DEFAULT_DAYS,
  clampWindowDays,
  formatDateWindowLabel,
  splitDateWindow,
  toGdtDate,
} from '../helpers/gdt-date-window.helper';
import {
  buildInvoiceIdentityWhere,
  pickOriginalInvoiceCandidate,
} from '../helpers/invoice-identity.helper';
import { sleep } from '../../common/utils/delay.util';
import { extractInvoiceMetadata } from '../helpers/invoice-metadata.helper';
import {
  resolveOutInvoiceBranchCode,
  resolveInInvoiceBranchCode,
} from '../helpers/invoice-branch.helper';
import { classifyInvoiceLine } from '../helpers/out-invoice-display.helper';
import { parseVietnamInvoiceXml } from '../xml-parser/vietnam-invoice-xml.parser';
import { solveGdtSvgCaptcha } from '../helpers/gdt-captcha-solver.helper';
import {
  GdtCookieJar,
  fetchGdtCaptchaWithSession,
  authenticateGdtWithSession,
} from '../helpers/gdt-session.helper';
import { encryptText, safeDecrypt } from '../../common/utils/encrypt.util';
import {
  extractVinfastItemCode,
  extractStandardItemCode,
} from '../helpers/vinfast-part-code.helper';

import { InvoiceCategoryAutopostService } from './sub-services/invoice-category-autopost.service';
import {
  InvoicePortalDetailApplier,
  PortalDetailItem,
} from './sub-services/invoice-portal-detail-applier.service';
import { LegacyFileRegistrarService } from '@/v2/modules/file-attachments-management/services/legacy-file-registrar.service';

export type PortalProgressEvent = {
  processId: string;
  type: string;
  total: number;
  current: number;
  message: string;
  completed: boolean;
  /** Hóa đơn đang xử lý, ví dụ `HĐ 1847 · C26MSP · CÔNG TY ABC` */
  currentItem?: string;
};

@Injectable()
export class InvoicePortalService implements OnModuleInit {
  private readonly logger = new Logger(InvoicePortalService.name);
  /** Lần đăng nhập lại đang chạy; các lời gọi đồng thời chờ chung kết quả này */
  private reloginInFlight: Promise<{
    token: string;
    cookies?: string;
  } | null> | null = null;
  private static readonly GDT_API_BASE_URL =
    'https://hoadondientu.gdt.gov.vn/api';
  private static readonly GDT_PROFILE_URL = `${InvoicePortalService.GDT_API_BASE_URL}/security-taxpayer/profile`;

  public readonly progress$ = new Subject<PortalProgressEvent>();

  constructor(
    @InjectRepository(ErpInvoice)
    private readonly repository: Repository<ErpInvoice>,
    @InjectRepository(CompanyProfile)
    private readonly companyProfileRepo: Repository<CompanyProfile>,
    @InjectRepository(BranchManagement)
    private readonly branchRepository: Repository<BranchManagement>,
    private readonly r2: R2Service,
    private readonly notificationsService: NotificationsPublisherService,
    private readonly lifecycleService: InvoiceLifecycleService,
    private readonly branchService: InvoiceBranchService,
    private readonly vinfastPartsService: VinfastPartsService,
    private readonly detailApplier: InvoicePortalDetailApplier,
    @Optional()
    private readonly categoryAutopostService?: InvoiceCategoryAutopostService,
    @Optional()
    private readonly fileRegistrar?: LegacyFileRegistrarService,
  ) {}

  // ---------------------------------------------------------------------------
  // Config, Session & Branch Pre-scan Cache
  // ---------------------------------------------------------------------------

  private readonly _sessionCookieJar = new GdtCookieJar();
  private readonly _branchIdCache = new Map<string, string>();
  private _isBranchCacheLoaded = false;

  async onModuleInit() {
    await this.preloadBranchCache();
  }

  public async preloadBranchCache(): Promise<Map<string, string>> {
    try {
      const branches = await this.branchRepository.find({
        where: { isActive: true },
        select: ['id', 'code', 'name'],
      });

      this._branchIdCache.clear();
      for (const branch of branches) {
        if (branch.code) {
          this._branchIdCache.set(branch.code.trim(), branch.id);
        }
      }
      this._isBranchCacheLoaded = true;
      this.logger.log(
        `Pre-scanned ${branches.length} active branches into cache (${Array.from(this._branchIdCache.keys()).join(', ')}).`,
      );
    } catch (err) {
      this.logger.error('Failed to pre-scan branches from DB', err);
    }
    return this._branchIdCache;
  }

  private async getBranchIdByCode(branchCode: string): Promise<string | null> {
    if (!this._isBranchCacheLoaded) {
      await this.preloadBranchCache();
    }

    if (this._branchIdCache.has(branchCode)) {
      return this._branchIdCache.get(branchCode)!;
    }

    const branch = await this.branchRepository.findOne({
      where: { code: branchCode, isActive: true },
      select: ['id'],
    });

    if (branch) {
      this._branchIdCache.set(branchCode, branch.id);
      return branch.id;
    }

    this.logger.debug(
      `Branch với code="${branchCode}" không tìm thấy trong DB`,
    );
    return null;
  }

  private async resolveBranchIdForOut(
    settlementOrder: string | null | undefined,
    buyerTaxCode?: string | null,
  ): Promise<string | null> {
    const branchCode = resolveOutInvoiceBranchCode(
      settlementOrder,
      buyerTaxCode,
    );
    return this.getBranchIdByCode(branchCode);
  }

  private async resolveBranchIdForIn(
    sellerTaxCode?: string | null,
    buyerTaxCode?: string | null,
  ): Promise<string | null> {
    const branchCode = resolveInInvoiceBranchCode(sellerTaxCode, buyerTaxCode);
    if (branchCode) {
      const branchId = await this.getBranchIdByCode(branchCode);
      if (branchId) return branchId;
    }
    return this.resolveHistoricalBranchForIn(sellerTaxCode ?? null);
  }

  private async resolveHistoricalBranchForIn(
    sellerTaxCode: string | null,
  ): Promise<string | null> {
    if (!sellerTaxCode) return null;

    const prior = await this.repository.findOne({
      where: {
        direction: 'IN',
        sellerTaxCode,
        branchId: Not(IsNull()),
        isDeleted: false,
      },
      order: { createdAt: 'DESC' },
      select: ['branchId'],
    });

    return prior?.branchId ?? null;
  }

  /**
   * Trạng thái cấu hình Cổng Thuế cho UI. Không trả token/cookies thô:
   * chỉ cho biết đã có hay chưa để tránh lộ phiên đăng nhập GDT.
   */
  async getPortalConfig(): Promise<{
    hasToken: boolean;
    hasCookies: boolean;
    username: string;
    hasPassword: boolean;
  }> {
    const profile = await this.companyProfileRepo.findOne({
      where: {},
      order: { created_at: 'ASC' },
    });
    return {
      hasToken: Boolean(profile?.gdt_portal_token),
      hasCookies: Boolean(profile?.gdt_portal_cookies),
      username: profile?.gdt_portal_username || profile?.tax_code || '',
      hasPassword: Boolean(profile?.gdt_portal_password),
    };
  }

  async getInternalPortalConfig(): Promise<{
    token: string;
    cookies: string;
    username: string;
    password?: string;
  }> {
    const profile = await this.companyProfileRepo.findOne({
      where: {},
      order: { created_at: 'ASC' },
    });
    return {
      token: profile?.gdt_portal_token || '',
      cookies: profile?.gdt_portal_cookies || '',
      username: profile?.gdt_portal_username || profile?.tax_code || '',
      password: safeDecrypt(profile?.gdt_portal_password) || undefined,
    };
  }

  async savePortalConfig(
    token: string,
    cookies?: string,
    username?: string,
    password?: string,
  ): Promise<void> {
    let profile = await this.companyProfileRepo.findOne({
      where: {},
      order: { created_at: 'ASC' },
    });

    const encryptedPassword =
      password !== undefined
        ? password
          ? encryptText(password)
          : ''
        : undefined;

    if (!profile) {
      profile = this.companyProfileRepo.create({
        company_name: 'Your Company Name',
        gdt_portal_token: token,
        gdt_portal_cookies: cookies,
        gdt_portal_username: username,
        gdt_portal_password: encryptedPassword,
      });
    } else {
      profile.gdt_portal_token = token;
      if (cookies !== undefined) {
        profile.gdt_portal_cookies = cookies;
      }
      if (username !== undefined) {
        profile.gdt_portal_username = username;
      }
      if (encryptedPassword !== undefined) {
        profile.gdt_portal_password = encryptedPassword;
      }
    }
    await this.companyProfileRepo.save(profile);
    GdtCronStateHelper.resume();
  }

  /**
   * Đăng nhập lại Cổng Thuế bằng tài khoản đã lưu.
   * - Đang tạm dừng vì sai mật khẩu (zero-lockout): không thử đăng nhập, tránh khóa tài khoản GDT.
   * - Nhiều lời gọi đồng thời (cron và thao tác thủ công) dùng chung một lần đăng nhập.
   */
  async autoReloginWithRetry(
    maxRetries = 3,
    retryDelayMs = 60000,
  ): Promise<{ token: string; cookies?: string } | null> {
    if (GdtCronStateHelper.isPaused()) {
      this.logger.warn(
        'Đang tạm dừng đăng nhập Cổng Thuế do sai mật khẩu. Không thử đăng nhập lại để tránh khóa tài khoản.',
      );
      return null;
    }
    if (!this.reloginInFlight) {
      this.reloginInFlight = this.runAutoRelogin(
        maxRetries,
        retryDelayMs,
      ).finally(() => {
        this.reloginInFlight = null;
      });
    }
    return this.reloginInFlight;
  }

  private async runAutoRelogin(
    maxRetries: number,
    retryDelayMs: number,
  ): Promise<{ token: string; cookies?: string } | null> {
    const config = await this.getInternalPortalConfig();
    if (!config.username || !config.password) {
      this.logger.warn(
        'Không thể tự động đăng nhập Cổng Thuế: Chưa lưu tên đăng nhập hoặc mật khẩu trong hệ thống',
      );
      return null;
    }

    this.logger.log(
      `Bắt đầu quy trình tự động đăng nhập Cổng Thuế cho MST ${config.username}...`,
    );

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        this.logger.log(
          `Lấy Captcha để đăng nhập Cổng Thuế (Lần thử ${attempt}/${maxRetries})...`,
        );
        const captcha = await this.getCaptcha();

        if (!captcha?.text || !captcha?.key) {
          this.logger.warn(
            `Không thể giải Captcha ở lần thử ${attempt}. Bỏ qua lượt này.`,
          );
          continue;
        }

        const loginRes = await this.loginWithCaptcha({
          username: config.username,
          password: config.password,
          cvalue: captcha.text,
          ckey: captcha.key,
        });

        if (loginRes?.success && loginRes?.token) {
          this.logger.log(
            `Tự động đăng nhập Cổng Thuế thành công ở lần ${attempt}!`,
          );
          const freshConfig = await this.getInternalPortalConfig();
          return {
            token: loginRes.token || freshConfig.token,
            cookies: freshConfig.cookies || undefined,
          };
        }
      } catch (err: any) {
        this.logger.warn(
          `Tự động đăng nhập lại lần ${attempt} thất bại: ${err?.message || err}`,
        );

        // Chặn retry nếu gặp lỗi 401/403 Unauthorized hoặc thông báo sai mật khẩu/tài khoản
        const errMsg = (err?.message || '').toLowerCase();
        const isAuthError =
          err?.status === 401 ||
          err?.status === 403 ||
          err instanceof UnauthorizedException ||
          errMsg.includes('401') ||
          errMsg.includes('403') ||
          errMsg.includes('mật khẩu') ||
          errMsg.includes('tài khoản') ||
          errMsg.includes('password') ||
          errMsg.includes('credentials') ||
          errMsg.includes('gdt_auth_failed');

        if (isAuthError) {
          GdtCronStateHelper.pauseDueToAuthError();
          this.logger.error(
            `Đăng nhập Cổng Thuế trả về lỗi xác thực (${err?.status || '401/403'}: ${err?.message}). Dừng retry ngay lập tức để tránh khóa tài khoản.`,
          );
          return null;
        }

        if (attempt < maxRetries) {
          this.logger.log(
            `Chờ ${Math.round(retryDelayMs / 1000)}s trước khi thử lại đăng nhập...`,
          );
          await sleep(retryDelayMs);
        }
      }
    }

    this.logger.error(
      `Tất cả ${maxRetries} lần tự động đăng nhập lại Cổng Thuế đều thất bại.`,
    );
    return null;
  }

  async getCaptcha(): Promise<{ content: string; key: string; text: string }> {
    try {
      const res = await fetchGdtCaptchaWithSession(this._sessionCookieJar);
      return {
        content: res.content,
        key: res.key,
        text: res.text,
      };
    } catch (err: any) {
      this.logger.error('Lỗi khi lấy captcha từ GDT', err);
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        err.message || 'Không thể kết nối đến máy chủ Cổng thuế để lấy Captcha',
      );
    }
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

    try {
      const authResult = await authenticateGdtWithSession({
        username,
        password,
        cvalue,
        ckey,
        jar: this._sessionCookieJar,
      });

      // Save token and credentials
      await this.savePortalConfig(
        authResult.token,
        authResult.cookies,
        username,
        password,
      );

      return {
        success: true,
        token: authResult.token,
        message: 'Đăng nhập Cổng Thuế thành công!',
      };
    } catch (err: any) {
      this.logger.error('Lỗi khi đăng nhập GDT portal', err);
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
        err.message || 'Không thể kết nối đến máy chủ Cổng thuế',
      );
    }
  }

  async checkTokenValid(token: string, cookies?: string): Promise<boolean> {
    if (!token) return false;
    try {
      const url = InvoicePortalService.GDT_PROFILE_URL;
      const res = await fetchWithRetry(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          ...(cookies ? { Cookie: cookies } : {}),
        },
      });
      return res.ok && res.status !== 401 && res.status !== 403;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Portal sync
  // ---------------------------------------------------------------------------

  async syncFromPortal(
    dto: PortalFetchDto,
    userId?: string,
    waitForCompletion = false,
  ) {
    let token = dto.token?.trim();
    let cookies = dto.cookies?.trim();
    if (!token) {
      const config = await this.getInternalPortalConfig();
      token = config.token;
      if (!cookies && config.cookies) cookies = config.cookies;
    }
    if (!token) {
      this.logger.log(
        'Chưa có token Portal. Đang thử tự động đăng nhập Cổng Thuế...',
      );
      const reAuth = await this.autoReloginWithRetry();
      if (reAuth) {
        token = reAuth.token;
        cookies = reAuth.cookies;
      } else {
        throw new BadRequestException('token is required');
      }
    }

    try {
      await this.validatePortalTaxpayer(token, cookies);
    } catch (err: any) {
      const errMsg = err?.message || err?.response?.message;
      if (errMsg === 'GDT_TOKEN_EXPIRED') {
        this.logger.warn(
          'Token GDT hết hạn khi xác thực hồ sơ. Đang tự động đăng nhập lại...',
        );
        const reAuth = await this.autoReloginWithRetry();
        if (!reAuth) {
          throw new BadRequestException('GDT_TOKEN_EXPIRED');
        }
        token = reAuth.token;
        cookies = reAuth.cookies;
        await this.validatePortalTaxpayer(token, cookies);
      } else {
        throw err;
      }
    }

    if (!dto.dateFrom || !dto.dateTo)
      throw new BadRequestException('dateFrom and dateTo are required');
    // Định dạng YYYY-MM-DD nên so sánh chuỗi đúng thứ tự thời gian
    if (dto.dateFrom > dto.dateTo)
      throw new BadRequestException('dateFrom không được sau dateTo');

    const type = dto.type ?? 'purchase';
    const direction: 'IN' | 'OUT' = type === 'purchase' ? 'IN' : 'OUT';

    const queryConfigs =
      type === 'purchase'
        ? [
            {
              basePath: `${InvoicePortalService.GDT_API_BASE_URL}/query/invoices/purchase`,
              ttxlyList: [5, 6],
              invoiceType: 'STANDARD',
            },
            {
              basePath: `${InvoicePortalService.GDT_API_BASE_URL}/sco-query/invoices/purchase`,
              ttxlyList: [8],
              invoiceType: 'CASH_REGISTER',
            },
          ]
        : [
            {
              basePath: `${InvoicePortalService.GDT_API_BASE_URL}/query/invoices/sold`,
              ttxlyList: [],
              invoiceType: 'STANDARD',
            },
          ];

    const windowDays = clampWindowDays(
      Number(process.env.GDT_QUERY_WINDOW_DAYS ?? GDT_WINDOW_DEFAULT_DAYS),
    );

    const task = async () => {
      try {
        const rawItems: any[] = [];
        let totalFromPortal = 0;
        let pagesFetched = 0;
        const maxPages = 50;
        let isFirstRequest = true;
        const failedSegments: string[] = [];
        let succeededRequests = 0;

        // Hàng đợi cửa sổ: cổng từ chối hoặc chạm trần thì chia đôi và đưa lại vào đầu hàng đợi.
        const windows = buildDateWindows(dto.dateFrom, dto.dateTo, windowDays);
        let truncatedWindows = 0;

        windowLoop: while (windows.length > 0) {
          const win = windows.shift()!;
          const windowMark = rawItems.length;
          // Mốc thống kê đầu cửa sổ: khi chia lại cửa sổ phải khôi phục đúng số liệu này
          const statsMark = {
            pages: pagesFetched,
            total: totalFromPortal,
            succeeded: succeededRequests,
            failed: failedSegments.length,
          };
          const rollbackWindow = () => {
            rawItems.length = windowMark;
            pagesFetched = statsMark.pages;
            totalFromPortal = statsMark.total;
            succeededRequests = statsMark.succeeded;
            failedSegments.length = statsMark.failed;
          };
          const formattedDate = formatDateWindowLabel(win);

          for (const cfg of queryConfigs) {
            const loopTtxlys =
              cfg.ttxlyList.length > 0 ? cfg.ttxlyList : [null];

            for (const currentTtxly of loopTtxlys) {
              let state: string | null = null;
              let pathPagesFetched = 0;

              do {
                const url = new URL(cfg.basePath);
                url.searchParams.set('sort', 'tdlap:desc');
                url.searchParams.set('size', '50');
                let searchStr = `tdlap=ge=${toGdtDate(win.from)}T00:00:00;tdlap=le=${toGdtDate(win.to)}T23:59:59`;
                if (currentTtxly !== null)
                  searchStr += `;ttxly==${currentTtxly}`;
                url.searchParams.set('search', searchStr);
                if (state) url.searchParams.set('state', state);

                this.progress$.next({
                  processId: 'sync-progress',
                  type: 'bulk',
                  total: 100,
                  current: pagesFetched,
                  message: `Đang lấy danh sách hóa đơn từ cơ quan thuế (ngày ${formattedDate}, trang ${pagesFetched + 1})...`,
                  completed: false,
                });

                if (!isFirstRequest) {
                  const delay = (4 + Math.random() * 3) * 1000;
                  await sleep(Math.round(delay));
                }
                isFirstRequest = false;

                const fetchHeaders: Record<string, string> = {
                  Authorization: `Bearer ${token}`,
                };
                if (cookies) fetchHeaders['Cookie'] = cookies;

                let response: Response | null = null;
                let fetchError: string | null = null;
                try {
                  response = await fetchWithRetry(url, {
                    headers: fetchHeaders,
                  });
                } catch (err: any) {
                  if (err instanceof GdtTokenExpiredError) {
                    this.logger.warn(
                      'Token hết hạn khi tải trang. Đang tự động đăng nhập lại...',
                    );
                    const reAuth = await this.autoReloginWithRetry();
                    if (!reAuth) {
                      failedSegments.push(
                        `token GDT hết hạn ngày ${formattedDate}: đăng nhập lại thất bại, dừng đồng bộ và giữ dữ liệu đã tải`,
                      );
                      break windowLoop;
                    }
                    token = reAuth.token;
                    cookies = reAuth.cookies;
                    fetchHeaders.Authorization = `Bearer ${token}`;
                    if (cookies) fetchHeaders['Cookie'] = cookies;
                    try {
                      response = await fetchWithRetry(url, {
                        headers: fetchHeaders,
                      });
                    } catch (retryErr: any) {
                      fetchError = String(retryErr?.message ?? retryErr);
                    }
                  } else {
                    fetchError =
                      err?.name === 'AbortError'
                        ? 'timeout (cổng thuế không phản hồi)'
                        : String(err?.message ?? err);
                  }
                }
                if (!response?.ok) {
                  // Cổng từ chối khoảng ngày (400): chia đôi cửa sổ và quét lại.
                  const parts =
                    response?.status === 400 ? splitDateWindow(win) : null;
                  if (parts) {
                    rollbackWindow();
                    windows.unshift(...parts);
                    truncatedWindows++;
                    continue windowLoop;
                  }
                  const segment = `${cfg.basePath.replace(InvoicePortalService.GDT_API_BASE_URL, '')}${currentTtxly !== null ? ` (ttxly=${currentTtxly})` : ''} ngày ${formattedDate} trang ${pathPagesFetched + 1}: ${fetchError ?? `HTTP ${response?.status}`}`;
                  this.logger.warn(`Portal request failed - ${segment}`);
                  failedSegments.push(segment);
                  break;
                }
                let payload: {
                  datas?: any[];
                  total?: number;
                  state?: string;
                } | null = null;
                let parseError: string | null = null;
                for (let attempt = 0; attempt <= 2 && !payload; attempt++) {
                  if (attempt > 0) {
                    await sleep(2000 * attempt);
                    try {
                      response = await fetchWithRetry(url, {
                        headers: fetchHeaders,
                      });
                    } catch (err: any) {
                      parseError = String(err?.message ?? err);
                      break;
                    }
                    if (!response.ok) break;
                  }
                  try {
                    payload = await parseGdtJson(response!);
                  } catch (err) {
                    if (!(err instanceof GdtNonJsonResponseError)) throw err;
                    parseError = err.message;
                    this.logger.warn(
                      `Cổng thuế trả non-JSON (lần ${attempt + 1}/3) ${cfg.basePath.replace(InvoicePortalService.GDT_API_BASE_URL, '')}: ${err.snippet}`,
                    );
                  }
                }

                if (!payload) {
                  const segment = `${cfg.basePath.replace(InvoicePortalService.GDT_API_BASE_URL, '')}${currentTtxly !== null ? ` (ttxly=${currentTtxly})` : ''} ngày ${formattedDate} trang ${pathPagesFetched + 1}: ${parseError ?? `HTTP ${response?.status}`}`;
                  this.logger.warn(`Portal request failed - ${segment}`);
                  failedSegments.push(segment);
                  break;
                }
                succeededRequests++;

                if (pathPagesFetched === 0) {
                  totalFromPortal += payload.total ?? 0;
                }

                if (payload.datas && payload.datas.length > 0) {
                  rawItems.push(
                    ...payload.datas.map((d: any) => ({
                      ...d,
                      __taxInvoiceType: cfg.invoiceType,
                    })),
                  );
                }

                state = payload.state ?? null;
                pathPagesFetched++;
                pagesFetched++;
              } while (state && pathPagesFetched < maxPages);

              // Chạm trần 50 trang: chia đôi cửa sổ thay vì bỏ sót âm thầm.
              if (state) {
                truncatedWindows++;
                const parts = splitDateWindow(win);
                if (parts) {
                  rollbackWindow();
                  windows.unshift(...parts);
                  continue windowLoop;
                }
                failedSegments.push(
                  `${cfg.basePath.replace(InvoicePortalService.GDT_API_BASE_URL, '')}${currentTtxly !== null ? ` (ttxly=${currentTtxly})` : ''} ngày ${formattedDate}: vượt ${maxPages * 50} bản ghi, không chia nhỏ hơn được`,
                );
              }
            }
          }
        }

        if (failedSegments.length > 0 && succeededRequests === 0) {
          throw new BadRequestException(
            `Cổng thuế liên tục báo lỗi, không lấy được dữ liệu. Chi tiết: ${failedSegments[0]}`,
          );
        }

        // Pre-scan DB branches before classification
        await this.preloadBranchCache();

        // Save to DB
        let created = 0;
        let skipped = 0;
        const errors: string[] = [];
        const identityConflicts: {
          invoiceNo: string;
          serialNo: string | null;
          existingTotal: string;
          newTotal: string;
        }[] = [];
        const backgroundSyncIds: string[] = [];

        for (const [idx, raw] of rawItems.entries()) {
          this.progress$.next({
            processId: 'sync-progress',
            type: 'bulk',
            total: rawItems.length,
            current: idx,
            message: `Đang lưu hóa đơn (${idx + 1}/${rawItems.length})...`,
            completed: false,
            currentItem: formatInvoiceProgressRef({
              invoiceNo: String(raw.shdon ?? ''),
              serialNo: raw.khhdon ?? null,
              partnerName: direction === 'IN' ? raw.nbten : raw.nmten,
            }),
          });
          try {
            const invoiceNo = String(raw.shdon ?? '');
            const serialNo = raw.khhdon ?? null;
            const taxInvoiceStatus =
              raw.tthai !== undefined && raw.tthai !== null
                ? Number(raw.tthai)
                : null;
            const taxProcessStatus =
              raw.ttxly !== undefined && raw.ttxly !== null
                ? Number(raw.ttxly)
                : null;
            const taxInvoiceType = raw.__taxInvoiceType || 'STANDARD';

            const identity = {
              direction,
              invoiceNo,
              serialNo,
              counterpartyTaxCode:
                direction === 'IN'
                  ? (raw.nbmst ?? null)
                  : (raw.nmmst ?? raw.mst ?? null),
              invoiceDate: parsePortalIsoDate(raw.tdlap),
            };
            const totalAmount = String(raw.tgtttbso ?? 0);
            const existing = await this.repository.findOne({
              where: buildInvoiceIdentityWhere({ ...identity, totalAmount }),
            });

            // Cùng khóa nhưng khác số tiền: lưu như hóa đơn khác, nhưng ghi nhận để kiểm tra.
            if (!existing) {
              const sameKey = await this.repository.findOne({
                where: buildInvoiceIdentityWhere(identity),
              });
              if (sameKey) {
                identityConflicts.push({
                  invoiceNo,
                  serialNo,
                  existingTotal: sameKey.totalAmount,
                  newTotal: totalAmount,
                });
              }
            }

            if (existing) {
              let updated = false;
              if (existing.taxInvoiceStatus !== taxInvoiceStatus) {
                existing.taxInvoiceStatus = taxInvoiceStatus;
                updated = true;
              }
              if (existing.taxProcessStatus !== taxProcessStatus) {
                existing.taxProcessStatus = taxProcessStatus;
                updated = true;
              }
              if (existing.taxInvoiceType !== taxInvoiceType) {
                existing.taxInvoiceType = taxInvoiceType;
                updated = true;
              }
              if (updated) await this.repository.save(existing);

              const isAdjustmentOrReplacement =
                taxInvoiceStatus === 2 ||
                taxInvoiceStatus === 3 ||
                existing.taxInvoiceStatus === 2 ||
                existing.taxInvoiceStatus === 3;
              const isMissingRelated =
                isAdjustmentOrReplacement && !existing.relatedInvoiceNo;

              if (
                !existing.xmlFileKey ||
                !existing.description ||
                isMissingRelated
              ) {
                backgroundSyncIds.push(existing.id);
              }
              skipped++;
              continue;
            }

            const vatRate = resolvePortalVatRate(raw);
            const invoice = this.repository.create({
              invoiceNo,
              serialNo,
              invoiceDate: parsePortalIsoDate(raw.tdlap),
              direction,
              status: 'CONFIRMED',
              taxInvoiceStatus,
              taxProcessStatus,
              taxInvoiceType,
              sellerTaxCode: raw.nbmst ?? null,
              sellerName: raw.nbten ?? null,
              sellerAddress: raw.nbdchi ?? null,
              buyerTaxCode: raw.nmmst ?? raw.mst ?? null,
              buyerName: raw.nmten ?? null,
              buyerAddress: raw.nmdchi ?? null,
              buyerPersonalName: raw.nmtnmua ?? null,
              buyerCccd: raw.nmcmnd ?? null,
              invoiceType: raw.thdon ?? null,
              preVatAmount: String(raw.tgtcthue ?? 0),
              vatRate,
              vatAmount: String(raw.tgtthue ?? 0),
              discountAmount: String(raw.ttcktmai ?? 0),
              totalAmount: String(raw.tgtttbso ?? 0),
              source: 'PORTAL',
              externalId: `${serialNo}_${invoiceNo}`,
            } as any);

            extractInvoiceMetadata(invoice);

            const saved = (await this.repository.save(
              invoice,
            )) as unknown as ErpInvoice;

            if (direction === 'OUT') {
              const branchId = await this.resolveBranchIdForOut(
                saved.settlementOrder,
                saved.buyerTaxCode,
              );
              if (branchId) {
                await this.branchService.assign([saved.id], [branchId], {
                  onlyIfUnassigned: true,
                });
              }
            }

            if (direction === 'IN') {
              const branchId = await this.resolveBranchIdForIn(
                saved.sellerTaxCode,
                saved.buyerTaxCode,
              );
              if (branchId) {
                await this.branchService.assign([saved.id], [branchId], {
                  onlyIfUnassigned: true,
                });
              }
            }

            backgroundSyncIds.push(saved.id);
            created++;
          } catch (err) {
            errors.push((err as Error).message);
          }
        }

        this.progress$.next({
          processId: 'sync-progress',
          type: 'bulk',
          total: rawItems.length,
          current: rawItems.length,
          message: `Đã lấy xong ${rawItems.length} hóa đơn. Đang chuyển sang tải chi tiết...`,
          completed: false,
        });

        if (backgroundSyncIds.length > 0) {
          this.downloadXmlsInBackground(backgroundSyncIds, token!, cookies)
            .then(async () => {
              if (direction === 'IN') {
                await this.vinfastPartsService.syncCatalog({
                  progress$: this.progress$,
                  dateFrom: dto.dateFrom,
                  dateTo: dto.dateTo,
                });
              }
              await this.vinfastPartsService.syncLedger({
                progress$: this.progress$,
                dateFrom: dto.dateFrom,
                dateTo: dto.dateTo,
              });
            })
            .catch((e) =>
              this.logger.error('XML background download failed', e),
            );
        } else {
          // Trigger sync directly if no background XML download needed.
          // Hóa đơn đã lưu xong, lỗi sổ phụ tùng không được làm hỏng kết quả đồng bộ GDT.
          try {
            if (direction === 'IN') {
              await this.vinfastPartsService.syncCatalog({
                progress$: this.progress$,
                dateFrom: dto.dateFrom,
                dateTo: dto.dateTo,
              });
            }
            await this.vinfastPartsService.syncLedger({
              progress$: this.progress$,
              dateFrom: dto.dateFrom,
              dateTo: dto.dateTo,
            });
          } catch (err) {
            this.logger.error(
              'Đồng bộ sổ phụ tùng sau khi lấy hóa đơn lỗi',
              err,
            );
          }
        }

        this.logger.log(
          `Background portal sync completed. Fetched: ${rawItems.length}, Imported: ${created}, Skipped: ${skipped}`,
        );
        if (errors.length > 0) {
          this.logger.error(
            `Sync errors (${errors.length}): ${errors.slice(0, 5).join(', ')}`,
          );
        }

        if (failedSegments.length > 0) {
          this.logger.warn(
            `Portal sync thiếu ${failedSegments.length} phần: ${failedSegments.slice(0, 5).join('; ')}`,
          );
          if (userId) {
            await this.notificationsService.createForUser(userId, {
              title: 'Đồng bộ hóa đơn chưa đầy đủ',
              message: `Cổng thuế báo lỗi ở ${failedSegments.length} phần nên chưa lấy được. Vui lòng đồng bộ lại sau. Ví dụ: ${failedSegments[0]}`,
              type: 'WARNING',
            });
          }
        }

        return {
          totalItemsFetched: rawItems.length,
          totalFromPortal,
          pagesFetched,
          imported: created,
          skipped,
          direction,
          errors,
          failedSegments,
          truncatedWindows,
          identityConflicts,
          xmlDownloadQueued: backgroundSyncIds.length,
        };
      } catch (err) {
        this.logger.error('Background portal sync failed', err);
        if (userId) {
          await this.notificationsService.createForUser(userId, {
            title: 'Lỗi đồng bộ hóa đơn',
            message: `Tiến trình đồng bộ hóa đơn bị lỗi: ${(err as Error).message}`,
            type: 'ERROR',
          });
        }
        throw err;
      }
    };

    if (waitForCompletion) {
      return await task();
    }

    // Fire-and-forget
    task().catch(() => {});

    return {
      totalItemsFetched: 0,
      totalFromPortal: 0,
      pagesFetched: 0,
      imported: 0,
      skipped: 0,
      direction,
      errors: [],
      xmlDownloadQueued: 0,
      note: 'Tiến trình đồng bộ đang chạy ngầm trên máy chủ. Vui lòng chờ ít phút.',
    };
  }

  // ---------------------------------------------------------------------------
  // Single invoice — reparse XML
  // ---------------------------------------------------------------------------

  async bulkDownloadXml(
    token: string | undefined,
    cookies: string | undefined,
    direction: 'IN' | 'OUT',
  ) {
    let activeToken = token?.trim();
    let activeCookies = cookies?.trim();
    if (!activeToken) {
      const cfg = await this.getInternalPortalConfig();
      activeToken = cfg.token;
      if (!activeCookies) activeCookies = cfg.cookies;
    }
    if (!activeToken) {
      const reAuth = await this.autoReloginWithRetry();
      if (reAuth) {
        activeToken = reAuth.token;
        activeCookies = reAuth.cookies;
      } else {
        throw new BadRequestException('Token portal là bắt buộc.');
      }
    }

    const invoices = await this.repository.find({
      where: [
        { source: 'PORTAL', direction, xmlFileKey: IsNull(), isDeleted: false },
        {
          source: 'PORTAL',
          direction,
          description: IsNull(),
          isDeleted: false,
        },
        {
          source: 'PORTAL',
          direction,
          taxInvoiceStatus: In([2, 3]),
          relatedInvoiceNo: IsNull(),
          isDeleted: false,
        },
      ],
    });

    const total = invoices.length;
    if (total === 0) {
      return {
        message: 'Không có hóa đơn nào thiếu XML hoặc Diễn giải cần tải lại.',
        count: 0,
      };
    }

    const processId = 'sync-progress';

    (async () => {
      this.logger.log(`Bắt đầu tải nền XML cho ${total} hóa đơn`);
      this.progress$.next({
        processId,
        type: 'bulk',
        total,
        current: 0,
        message: `Đang tải chi tiết & XML hàng loạt (0/${total})...`,
        completed: false,
      });

      let current = 0;
      for (const inv of invoices) {
        const currentItem = formatInvoiceProgressRef({
          invoiceNo: inv.invoiceNo,
          serialNo: inv.serialNo,
          partnerName: inv.direction === 'IN' ? inv.sellerName : inv.buyerName,
        });
        this.progress$.next({
          processId,
          type: 'bulk',
          total,
          current,
          message: `Đang tải chi tiết & XML hàng loạt (${current + 1}/${total})...`,
          completed: false,
          currentItem,
        });
        try {
          await this.downloadAndSaveXml(inv as any, activeToken, activeCookies);
          current++;
          this.progress$.next({
            processId,
            type: 'bulk',
            total,
            current,
            message: `Đang tải chi tiết & XML hàng loạt (${current}/${total})...`,
            completed: false,
            currentItem,
          });
          await sleep(500);
        } catch (e) {
          this.logger.warn(
            `Lỗi tải XML cho ${inv.invoiceNo}: ${(e as Error).message}`,
          );
        }
      }

      this.progress$.next({
        processId,
        type: 'bulk',
        total,
        current,
        message: `Đã hoàn tất tải hàng loạt ${total} hóa đơn!`,
        completed: true,
      });
      this.logger.log(`Hoàn thành tải nền XML cho ${total} hóa đơn`);
    })().catch((err) => {
      this.logger.error('Lỗi khi chạy background bulk download', err);
    });

    return {
      message: `Đang tải lại XML ngầm cho ${invoices.length} hóa đơn. Vui lòng chờ ít phút.`,
      count: invoices.length,
    };
  }

  async syncDetailFromPortal(
    id: string,
    token?: string,
    cookies?: string,
  ): Promise<ErpInvoice> {
    let activeToken = token?.trim();
    let activeCookies = cookies?.trim();
    if (!activeToken) {
      const cfg = await this.getInternalPortalConfig();
      activeToken = cfg.token;
      if (!activeCookies) activeCookies = cfg.cookies;
    }
    if (!activeToken) {
      const cfg = await this.getInternalPortalConfig();
      if (!cfg.username || !cfg.password) {
        this.logger.warn(
          `Chưa cấu hình Token hoặc Tài khoản Cổng Thuế, bỏ qua đồng bộ chi tiết cho hóa đơn ${id}`,
        );
        return (await this.lifecycleService.findOne(id)).data as ErpInvoice;
      }
      const reAuth = await this.autoReloginWithRetry();
      if (reAuth) {
        activeToken = reAuth.token;
        activeCookies = reAuth.cookies;
      } else {
        this.logger.warn(
          `Tự động đăng nhập Cổng Thuế không thành công, bỏ qua đồng bộ chi tiết cho hóa đơn ${id}`,
        );
        return (await this.lifecycleService.findOne(id)).data as ErpInvoice;
      }
    }

    const invoiceResp = await this.lifecycleService.findOne(id);
    const invoice = invoiceResp.data as any;
    const oldStatus = invoice.taxInvoiceStatus;

    await this.syncInvoiceDetailFromJson(invoice, activeToken, activeCookies);

    const updatedResp = await this.lifecycleService.findOne(id);
    const updatedInvoice = updatedResp.data as any;

    if (
      oldStatus !== updatedInvoice.taxInvoiceStatus ||
      !updatedInvoice.xmlFileKey
    ) {
      this.logger.log(
        `Invoice ${invoice.invoiceNo} status changed (${oldStatus} -> ${updatedInvoice.taxInvoiceStatus}) or XML missing, re-downloading XML...`,
      );
      // Extracted XML download logic instead of calling downloadAndSaveXml (which re-syncs JSON)
      await this.downloadXmlOnly(updatedInvoice, activeToken, activeCookies);
    }

    // Tra cứu và cập nhật HĐ gốc nếu hóa đơn là điều chỉnh (2) hoặc thay thế (3)
    const latestStatus = updatedInvoice.taxInvoiceStatus;
    if (latestStatus === 2 || latestStatus === 3) {
      const relativeInfo = await this.fetchRelativeInvoice(
        updatedInvoice,
        activeToken,
        activeCookies,
      );
      if (relativeInfo?.shdgoc) {
        await this.repository.update(updatedInvoice.id, {
          relatedInvoiceNo: relativeInfo.shdgoc,
          relatedSerialNo: relativeInfo.khhdgoc ?? null,
        });
        await this.syncRelatedInvoiceStatus(
          relativeInfo,
          updatedInvoice,
          activeToken,
          activeCookies,
        );
      }
    }

    // Trigger Vinfast ledger sync in the background to update any new data
    this.vinfastPartsService
      .syncLedger({ invoiceIds: [invoice.id] })
      .catch((e) =>
        this.logger.error(
          `Failed to sync Vinfast ledger for ${invoice.invoiceNo}: ${e.message}`,
        ),
      );

    // Trigger AI classification & auto-post for input invoices
    if (this.categoryAutopostService && invoice.direction === 'IN') {
      this.categoryAutopostService
        .classifyAndAutoPost(invoice.id)
        .catch((e) =>
          this.logger.warn(
            `AI classify and auto-post error for invoice ${invoice.invoiceNo}: ${e?.message}`,
          ),
        );
    }

    return (await this.lifecycleService.findOne(id)).data as ErpInvoice;
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private async downloadXmlsInBackground(
    invoiceIds: string[],
    token: string,
    cookies?: string,
  ): Promise<void> {
    const processId = 'sync-progress';
    const invoices = await this.repository.findByIds(invoiceIds);
    const targets = invoices.filter(
      (inv) =>
        !inv.xmlFileKey ||
        !inv.description ||
        ((inv.taxInvoiceStatus === 2 || inv.taxInvoiceStatus === 3) &&
          !inv.relatedInvoiceNo),
    );

    const total = targets.length;
    if (total === 0) return;

    this.progress$.next({
      processId,
      type: 'sync',
      total,
      current: 0,
      message: `Đang tải chi tiết & XML (0/${total})...`,
      completed: false,
    });

    let current = 0;
    for (let i = 0; i < targets.length; i++) {
      const inv = targets[i];
      const currentItem = formatInvoiceProgressRef({
        invoiceNo: inv.invoiceNo,
        serialNo: inv.serialNo,
        partnerName: inv.direction === 'IN' ? inv.sellerName : inv.buyerName,
      });
      this.progress$.next({
        processId,
        type: 'sync',
        total,
        current,
        message: `Đang tải chi tiết & XML (${current + 1}/${total})...`,
        completed: false,
        currentItem,
      });
      await this.downloadAndSaveXml(inv, token, cookies).catch((e) =>
        this.logger.error(`Error downloading XML for ${inv.invoiceNo}:`, e),
      );
      current++;
      this.progress$.next({
        processId,
        type: 'sync',
        total,
        current,
        message: `Đang tải chi tiết & XML (${current}/${total})...`,
        completed: false,
        currentItem,
      });
      if (i + 1 < targets.length) {
        const delay = (4 + Math.random() * 3) * 1000;
        await sleep(Math.round(delay));
      }
    }

    this.progress$.next({
      processId,
      type: 'sync',
      total,
      current,
      message: `Đã hoàn tất tải ${total} hóa đơn!`,
      completed: true,
    });
    this.logger.log(`XML download complete: ${targets.length} files processed`);
  }

  async downloadAndSaveXml(
    invoice: ErpInvoice,
    token: string,
    cookies?: string,
  ): Promise<void> {
    await this.syncInvoiceDetailFromJson(invoice, token, cookies);

    if (invoice.direction === 'OUT') {
      const updated = await this.repository.findOne({
        where: { id: invoice.id },
        select: [
          'id',
          'settlementOrder',
          'branchId',
          'branchIds',
          'buyerTaxCode',
        ],
      });
      if (updated) {
        const newBranchId = await this.resolveBranchIdForOut(
          updated.settlementOrder,
          updated.buyerTaxCode,
        );
        if (newBranchId && readBranchIds(updated).length === 0) {
          await this.branchService.assign([invoice.id], [newBranchId], {
            onlyIfUnassigned: true,
          });
          this.logger.log(
            `Branch updated for invoice ${invoice.invoiceNo}: ${updated.branchId} -> ${newBranchId}`,
          );
        }
      }
    } else if (invoice.direction === 'IN') {
      const updated = await this.repository.findOne({
        where: { id: invoice.id },
        select: [
          'id',
          'sellerTaxCode',
          'buyerTaxCode',
          'branchId',
          'branchIds',
        ],
      });
      if (updated) {
        const newBranchId = await this.resolveBranchIdForIn(
          updated.sellerTaxCode,
          updated.buyerTaxCode,
        );
        if (newBranchId && readBranchIds(updated).length === 0) {
          await this.branchService.assign([invoice.id], [newBranchId], {
            onlyIfUnassigned: true,
          });
          this.logger.log(
            `Branch updated for IN invoice ${invoice.invoiceNo}: ${updated.branchId} -> ${newBranchId}`,
          );
        }
      }
    }

    await sleep(2000);
    await this.downloadXmlOnly(invoice, token, cookies);

    // Xử lý hóa đơn điều chỉnh (tthai = 2) hoặc thay thế (tthai = 3)
    const latestInvoice =
      (await this.repository.findOne({
        where: { id: invoice.id },
      })) ?? invoice;

    const status = latestInvoice.taxInvoiceStatus;
    if (status === 2 || status === 3) {
      const relativeInfo = await this.fetchRelativeInvoice(
        latestInvoice,
        token,
        cookies,
      );
      if (relativeInfo?.shdgoc) {
        await this.repository.update(latestInvoice.id, {
          relatedInvoiceNo: relativeInfo.shdgoc,
          relatedSerialNo: relativeInfo.khhdgoc ?? null,
        });
        await this.syncRelatedInvoiceStatus(
          relativeInfo,
          latestInvoice,
          token,
          cookies,
        );
      }
    }

    // Trigger AI classification & auto-post for input invoices in background sync
    if (this.categoryAutopostService && invoice.direction === 'IN') {
      this.categoryAutopostService
        .classifyAndAutoPost(invoice.id)
        .catch((e) =>
          this.logger.warn(
            `AI classify and auto-post error for invoice ${invoice.invoiceNo}: ${e?.message}`,
          ),
        );
    }
  }

  /**
   * Fetch relative invoice information from GDT Portal (/relative API).
   * Only triggers when invoice status indicates adjustment (2) or replacement (3).
   * Supports both query and sco-query endpoints.
   */
  async fetchRelativeInvoice(
    invoice: ErpInvoice,
    token: string,
    cookies?: string,
  ): Promise<{
    shdgoc: string;
    khhdgoc: string | null;
    khmshdgoc?: number | null;
    lhdgoc?: number | null;
    nbmst?: string | null;
  } | null> {
    const status = invoice.taxInvoiceStatus;
    if (status !== 2 && status !== 3) {
      return null;
    }

    try {
      let endpoints: string[] = [];
      if (invoice.taxInvoiceType === 'CASH_REGISTER') {
        endpoints = ['sco-query'];
      } else if (invoice.taxInvoiceType === 'STANDARD') {
        endpoints = ['query'];
      } else {
        endpoints = ['query', 'sco-query'];
      }

      const fetchHeaders: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (cookies) fetchHeaders['Cookie'] = cookies;

      let res: Response | null = null;
      for (let i = 0; i < endpoints.length; i++) {
        const ep = endpoints[i];
        const url = new URL(
          `${InvoicePortalService.GDT_API_BASE_URL}/${ep}/invoices/relative`,
        );
        url.searchParams.set('nbmst', invoice.sellerTaxCode ?? '');
        url.searchParams.set('khmshdon', '1');
        url.searchParams.set('khhdon', invoice.serialNo ?? '');
        url.searchParams.set('shdon', invoice.invoiceNo);

        res = await fetchWithRetry(
          url.toString(),
          { headers: fetchHeaders },
          i === endpoints.length - 1 ? 2 : 0,
        );
        if (res.ok) break;
      }

      if (!res || !res.ok) {
        this.logger.warn(
          `Failed to fetch relative invoice for ${invoice.invoiceNo}: HTTP ${res?.status ?? 'Unknown'}`,
        );
        return null;
      }

      let json: any;
      try {
        json = await parseGdtJson(res);
      } catch (err) {
        if (!(err instanceof GdtNonJsonResponseError)) throw err;
        this.logger.warn(
          `Relative invoice ${invoice.invoiceNo} trả non-JSON: ${err.snippet}`,
        );
        return null;
      }
      if (!json || json.shdgoc == null || String(json.shdgoc).trim() === '') {
        return null;
      }

      return {
        shdgoc: String(json.shdgoc).trim(),
        khhdgoc: json.khhdgoc ? String(json.khhdgoc).trim() : null,
        khmshdgoc: json.khmshdgoc != null ? Number(json.khmshdgoc) : null,
        lhdgoc: json.lhdgoc != null ? Number(json.lhdgoc) : null,
        nbmst: json.nbmst ? String(json.nbmst).trim() : invoice.sellerTaxCode,
      };
    } catch (err) {
      this.logger.warn(
        `fetchRelativeInvoice error for ${invoice.invoiceNo}: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /**
   * Sync related original invoice status in DB and re-download its latest XML/ZIP.
   * If original invoice is found:
   * - If current invoice is adjustment (tthai === 3) -> original taxInvoiceStatus = 5 (bị điều chỉnh)
   * - If current invoice is replacement (tthai === 2) -> original taxInvoiceStatus = 4 (bị thay thế)
   * - Re-download latest XML/ZIP from GDT portal to R2 for the original invoice.
   * If not found in DB: log warning and skip.
   */
  async syncRelatedInvoiceStatus(
    relativeInfo: {
      shdgoc: string;
      khhdgoc?: string | null;
      nbmst?: string | null;
    },
    currentInvoice: ErpInvoice,
    token?: string,
    cookies?: string,
  ): Promise<void> {
    try {
      const whereClause: any = {
        invoiceNo: String(relativeInfo.shdgoc),
        direction: currentInvoice.direction,
        isDeleted: false,
      };

      if (relativeInfo.khhdgoc) {
        whereClause.serialNo = relativeInfo.khhdgoc;
      }

      // For IN invoices, match sellerTaxCode to avoid ambiguity across different vendors
      if (currentInvoice.direction === 'IN' && relativeInfo.nbmst) {
        whereClause.sellerTaxCode = relativeInfo.nbmst;
      }
      // For OUT invoices, the counterparty is the buyer
      if (currentInvoice.direction === 'OUT' && currentInvoice.buyerTaxCode) {
        whereClause.buyerTaxCode = currentInvoice.buyerTaxCode;
      }

      // Cùng số/ký hiệu có thể tồn tại ở nhiều năm: chọn đúng bản ghi gốc.
      const candidates = await this.repository.find({
        where: whereClause,
        order: { invoiceDate: 'DESC' },
      });
      const original = pickOriginalInvoiceCandidate(
        candidates,
        currentInvoice.invoiceDate,
      );
      if (candidates.length > 1 && !original) {
        this.logger.warn(
          `Không xác định được HĐ gốc ${relativeInfo.shdgoc} (nhiều bản ghi khác năm, không có bản nào trước ngày ${currentInvoice.invoiceDate}), bỏ qua cập nhật trạng thái.`,
        );
      }
      if (original) {
        // tthai = 3 (current is adjustment) -> original becomes 5 (bị điều chỉnh)
        // tthai = 2 (current is replacement) -> original becomes 4 (bị thay thế)
        const newStatus = currentInvoice.taxInvoiceStatus === 3 ? 5 : 4;
        await this.repository.update(original.id, {
          taxInvoiceStatus: newStatus,
        });
        this.logger.log(
          `Updated related original invoice ${original.invoiceNo} (serial: ${original.serialNo}) status from ${original.taxInvoiceStatus} -> ${newStatus}`,
        );

        // Tải lại file XML/ZIP mới nhất của HĐ gốc lên R2
        if (token) {
          original.taxInvoiceStatus = newStatus;
          await this.downloadXmlOnly(original, token, cookies).catch((err) =>
            this.logger.warn(
              `Không thể tải lại XML cho HĐ gốc ${original.invoiceNo}: ${(err as Error).message}`,
            ),
          );
        }
      } else {
        this.logger.warn(
          `Related original invoice shdgoc=${relativeInfo.shdgoc} khhdgoc=${relativeInfo.khhdgoc ?? 'N/A'} not found in DB (direction: ${currentInvoice.direction}), skipping status update.`,
        );
      }
    } catch (err) {
      this.logger.error(
        `syncRelatedInvoiceStatus error for shdgoc ${relativeInfo.shdgoc}: ${(err as Error).message}`,
      );
    }
  }

  async downloadXmlOnly(
    invoice: ErpInvoice,
    token: string,
    cookies?: string,
  ): Promise<void> {
    try {
      let endpoints: string[] = [];
      if (invoice.taxInvoiceType === 'CASH_REGISTER') {
        endpoints = ['sco-query'];
      } else if (invoice.taxInvoiceType === 'STANDARD') {
        endpoints = ['query'];
      } else {
        endpoints = ['query', 'sco-query'];
      }

      const fetchHeaders: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (cookies) fetchHeaders['Cookie'] = cookies;

      let res: Response | null = null;
      for (let i = 0; i < endpoints.length; i++) {
        const ep = endpoints[i];
        const url = new URL(
          `${InvoicePortalService.GDT_API_BASE_URL}/${ep}/invoices/export-xml`,
        );
        url.searchParams.set('nbmst', invoice.sellerTaxCode ?? '');
        url.searchParams.set('khhdon', invoice.serialNo ?? '');
        url.searchParams.set('shdon', invoice.invoiceNo);
        url.searchParams.set('khmshdon', '1');

        res = await fetchWithRetry(
          url.toString(),
          { headers: fetchHeaders },
          i === endpoints.length - 1 ? 2 : 0,
        );
        if (res.ok) break;
      }

      if (!res || !res.ok) {
        this.logger.warn(
          `XML download failed for invoice ${invoice.invoiceNo}: HTTP ${res?.status ?? 'Unknown'}`,
        );
        return;
      }

      const arrayBuffer = await res.arrayBuffer();
      const xmlBuffer = Buffer.from(arrayBuffer);
      const isZip =
        xmlBuffer.length > 4 && xmlBuffer[0] === 0x50 && xmlBuffer[1] === 0x4b;
      const ext = isZip ? 'zip' : 'xml';
      const contentType = isZip ? 'application/zip' : 'application/xml';

      const mst =
        invoice.direction === 'IN'
          ? invoice.sellerTaxCode
          : invoice.buyerTaxCode;
      const xmlKey = buildInvoiceR2Key({
        direction: invoice.direction,
        invoiceDate: invoice.invoiceDate,
        taxCode: mst,
        serialNo: invoice.serialNo,
        invoiceNo: invoice.invoiceNo,
        ext,
      });

      const { xmlString } = extractXmlFromBuffer(xmlBuffer);

      await this.r2.uploadBuffer(xmlKey, xmlBuffer, contentType);

      const updateData: any = { xmlFileKey: xmlKey };

      await this.repository.update(invoice.id, updateData);
      await this.fileRegistrar?.registerInvoiceFile({
        invoiceId: invoice.id,
        fileKey: xmlKey,
        column: 'xml_file_key',
        fileSize: xmlBuffer.length,
      });
      this.logger.log(`XML saved for invoice ${invoice.invoiceNo}: ${xmlKey}`);
    } catch (err) {
      this.logger.warn(
        `downloadXmlOnly error for ${invoice.invoiceNo}: ${(err as Error).message}`,
      );
    }
  }

  async syncInvoiceDetailFromJson(
    invoice: ErpInvoice,
    token: string,
    cookies?: string,
  ): Promise<string | undefined> {
    try {
      let endpoints: string[] = [];
      if (invoice.taxInvoiceType === 'CASH_REGISTER') {
        endpoints = ['sco-query'];
      } else if (invoice.taxInvoiceType === 'STANDARD') {
        endpoints = ['query'];
      } else {
        endpoints = ['query', 'sco-query'];
      }

      const fetchHeaders: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (cookies) fetchHeaders['Cookie'] = cookies;

      let res: Response | null = null;
      for (let i = 0; i < endpoints.length; i++) {
        const ep = endpoints[i];
        const url = new URL(
          `${InvoicePortalService.GDT_API_BASE_URL}/${ep}/invoices/detail`,
        );
        url.searchParams.set('nbmst', invoice.sellerTaxCode ?? '');
        url.searchParams.set('khhdon', invoice.serialNo ?? '');
        url.searchParams.set('shdon', invoice.invoiceNo);
        url.searchParams.set('khmshdon', '1');

        res = await fetchWithRetry(
          url.toString(),
          { headers: fetchHeaders },
          i === endpoints.length - 1 ? 2 : 0,
        );
        if (res.ok) break;
      }

      if (!res || !res.ok) {
        this.logger.warn(
          `Failed to fetch JSON detail for ${invoice.invoiceNo}: HTTP ${res?.status ?? 'Unknown'}`,
        );
        return;
      }

      const json = await res.json();

      const items = (json.hdhhdvu || []).map((i: any) => {
        const preVat = i.thtien != null ? Number(i.thtien) : 0;
        let vRate: number | undefined = undefined;
        if (i.tsuat != null) {
          const n =
            typeof i.tsuat === 'string' ? parseFloat(i.tsuat) : Number(i.tsuat);
          if (!isNaN(n)) vRate = n;
        }
        const decimalRate =
          vRate != null ? (Math.abs(vRate) > 1 ? vRate / 100 : vRate) : 0;
        let vatAmt = i.tthue != null ? Number(i.tthue) : 0;
        if (!vatAmt && decimalRate && preVat) {
          vatAmt = Math.round(preVat * decimalRate);
        }
        const disc = i.stckhau != null ? Number(i.stckhau) : 0;
        const total = preVat + vatAmt - disc;

        const rawCode = i.mhhdvu || i.mhang || i.ma || undefined;
        const resolved = extractStandardItemCode({
          description: i.ten,
          itemCode: rawCode,
          unit: i.dvtinh,
          preVatAmount: preVat,
          discountAmount: disc,
          sellerName: json.nbten,
          sellerTaxCode: invoice.sellerTaxCode,
          direction: invoice.direction,
        });
        const itemCode = resolved.itemCode || rawCode || undefined;

        return {
          itemCode,
          description: i.ten,
          unit: i.dvtinh,
          quantity: i.sluong != null ? Number(i.sluong) : undefined,
          unitPrice: i.dgia != null ? Number(i.dgia) : undefined,
          preVatAmount: preVat,
          vatRate: vRate,
          vatAmount: vatAmt,
          discountAmount: disc,
          totalAmount: total,
        };
      });

      const invoiceLineCount = items.length;

      const normalizedItems = items.map((item: any) => {
        const classification = classifyInvoiceLine(item, {
          buyerTaxCode: invoice.buyerTaxCode,
          direction: invoice.direction,
          invoiceLineCount,
          taxInvoiceStatus: invoice.taxInvoiceStatus,
          headerDiscountAmount:
            json.ttcktmai != null ? Number(json.ttcktmai) : 0,
        });
        return {
          ...item,
          ...classification,
        };
      });

      // Chỉ áp field GDT-owned; dòng hàng khớp giữ id, field ERP tự quản (ghi chú, danh mục, chi nhánh, mã hàng) giữ nguyên.
      await this.detailApplier.applyPortalDetail(invoice.id, {
        header: {
          preVatAmount:
            json.tgtcthue != null ? Number(json.tgtcthue) : undefined,
          vatAmount: json.tgtthue != null ? Number(json.tgtthue) : undefined,
          discountAmount:
            json.ttcktmai != null ? Number(json.ttcktmai) : undefined,
          totalAmount:
            json.tgtttbso != null ? Number(json.tgtttbso) : undefined,
          sellerName: json.nbten,
          sellerAddress: json.nbdchi,
          buyerName: json.nmten,
          buyerAddress: json.nmdchi,
          buyerPersonalName: json.nmtnmua,
          buyerCccd: json.nmcmnd,
          buyerTaxCode: json.mst,
          description: items.length > 0 ? items[0].description : undefined,
          taxInvoiceStatus:
            json.tthai !== undefined && json.tthai !== null
              ? Number(json.tthai)
              : undefined,
          taxProcessStatus:
            json.ttxly !== undefined && json.ttxly !== null
              ? Number(json.ttxly)
              : undefined,
        },
        items: normalizedItems as PortalDetailItem[],
      });

      this.logger.log(
        `Invoice details synced from JSON for ${invoice.invoiceNo}`,
      );
      return json.id || json.tgmtt;
    } catch (err) {
      this.logger.warn(
        `syncInvoiceDetailFromJson error for ${invoice.invoiceNo}: ${(err as Error).message}`,
      );
      return undefined;
    }
  }

  private normalizeTaxCode(value?: string | null): string | null {
    if (!value) return null;
    const normalized = String(value)
      .replace(/[^0-9A-Za-z]/g, '')
      .toUpperCase();
    return normalized || null;
  }

  private collectProfileTaxCodes(profile: any): string[] {
    const bag = new Set<string>();
    const add = (val?: string | null) => {
      const normalized = this.normalizeTaxCode(val);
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
        .map((s: string) => s.trim())
        .filter(Boolean)
        .forEach((s: string) => add(s));
    }

    if (Array.isArray(groupIds)) {
      groupIds.forEach((s: any) => add(String(s ?? '')));
    }

    if (Array.isArray(profile?.tinInfoTT86?.dsMst)) {
      profile.tinInfoTT86.dsMst.forEach((s: any) => add(String(s ?? '')));
    }

    return [...bag];
  }

  private async validatePortalTaxpayer(
    token: string,
    cookies?: string,
  ): Promise<void> {
    const profile = await this.companyProfileRepo.findOne({
      where: {},
      order: { created_at: 'ASC' },
    });

    const expectedTaxCode = this.normalizeTaxCode(profile?.tax_code);
    if (!expectedTaxCode) {
      throw new BadRequestException('GDT_COMPANY_TAX_CODE_NOT_CONFIGURED');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (cookies) headers.Cookie = cookies;

    const response = await fetchWithRetry(
      InvoicePortalService.GDT_PROFILE_URL,
      {
        headers,
      },
    );

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('GDT_TOKEN_EXPIRED');
      }
      throw new BadRequestException('GDT_PROFILE_FETCH_FAILED');
    }

    const taxpayerProfile = await response.json();
    const actualTaxCodes = this.collectProfileTaxCodes(taxpayerProfile);

    if (actualTaxCodes.length === 0) {
      throw new BadRequestException('GDT_PROFILE_MISSING_TAX_CODE');
    }

    if (!actualTaxCodes.includes(expectedTaxCode)) {
      this.logger.warn(
        `GDT taxpayer mismatch. expected=${expectedTaxCode} actual=${actualTaxCodes.join(',')}`,
      );
      throw new BadRequestException('GDT_TAXPAYER_MISMATCH');
    }
  }
}
