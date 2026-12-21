import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AI_GATEWAY_PORT, AI_TIERS } from '@/v2/core/engines/ai-hub';
import type { AiGatewayPort, AiTier } from '@/v2/core/engines/ai-hub';

/**
 * Lỗi cấu hình bộ giải captcha (gateway AI tắt, tier chưa có model, key bị 9router từ chối).
 * Thử lại không giải quyết được -> adapter phải dừng ngay, không lặp vòng retry và không tải thêm captcha.
 */
export class CaptchaSolverConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptchaSolverConfigError';
  }
}

export const CAPTCHA_FEATURE_CODE = 'EINVOICE_CAPTCHA';
const DEFAULT_TIER: AiTier = 'low';
const CAPTCHA_PROMPT =
  'Look at this captcha image carefully. It contains 4-6 alphanumeric characters. Return ONLY the exact text/characters with NO spaces, NO punctuation, NO formatting, NO markdown, NO explanations.';

/** Giải captcha của cổng NCC hóa đơn qua AI gateway V2, theo tier `AI_HUB_EINVOICE_CAPTCHA_TIER` (mặc định `low`). */
@Injectable()
export class InvoiceCaptchaSolverService {
  private readonly logger = new Logger(InvoiceCaptchaSolverService.name);
  private readonly tier: AiTier;

  constructor(
    configService: ConfigService,
    @Inject(AI_GATEWAY_PORT) private readonly gateway: AiGatewayPort,
  ) {
    const configured = configService.get<string>(
      'AI_HUB_EINVOICE_CAPTCHA_TIER',
    );
    this.tier = AI_TIERS.includes(configured as AiTier)
      ? (configured as AiTier)
      : DEFAULT_TIER;
  }

  async solveCaptchaImage(
    imageBuffer: Buffer,
    mimeType: string = 'image/png',
  ): Promise<string> {
    return this.solveCaptchaBase64(imageBuffer.toString('base64'), mimeType);
  }

  async solveCaptchaBase64(
    base64Data: string,
    mimeType: string = 'image/png',
  ): Promise<string> {
    const cleanBase64 = base64Data.replace(
      /^data:image\/[a-zA-Z]+;base64,/,
      '',
    );

    let content: string;
    try {
      const result = await this.gateway.complete({
        tier: this.tier,
        featureCode: CAPTCHA_FEATURE_CODE,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: CAPTCHA_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${cleanBase64}` },
              },
            ],
          },
        ],
        temperature: 0.1,
        maxTokens: 20,
      });
      content = result.content;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof ServiceUnavailableException) {
        throw new CaptchaSolverConfigError(
          `AI captcha config error: ${message}`,
        );
      }
      this.logger.error(`AI captcha error: ${message}`);
      throw new Error(`AI captcha error: ${message}`);
    }

    const rawAnswer = content?.trim() ?? '';
    const cleaned = rawAnswer.replace(/[^a-zA-Z0-9]/g, '');
    this.logger.debug(`Solved captcha: "${rawAnswer}" -> "${cleaned}"`);
    return cleaned;
  }
}
