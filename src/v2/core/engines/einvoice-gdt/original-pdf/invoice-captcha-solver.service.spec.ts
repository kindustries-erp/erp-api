import {
  BadGatewayException,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AiCompletionResult } from '@/v2/core/engines/ai-hub';
import {
  CAPTCHA_FEATURE_CODE,
  CaptchaSolverConfigError,
  InvoiceCaptchaSolverService,
} from './invoice-captcha-solver.service';

const configWith = (tier?: string) =>
  ({
    get: jest.fn((key: string) =>
      key === 'AI_HUB_EINVOICE_CAPTCHA_TIER' ? tier : undefined,
    ),
  }) as unknown as ConfigService;

const answer = (content: string): AiCompletionResult => ({
  content,
  tier: 'low',
  model: 'm-low',
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
  latencyMs: 5,
});

describe('InvoiceCaptchaSolverService', () => {
  let gateway: { complete: jest.Mock };
  let service: InvoiceCaptchaSolverService;

  beforeEach(() => {
    gateway = { complete: jest.fn() };
    service = new InvoiceCaptchaSolverService(configWith(), gateway);
  });

  it('gọi gateway tier low mặc định, gửi ảnh base64 và làm sạch kết quả', async () => {
    gateway.complete.mockResolvedValue(answer(' 6898\n'));

    await expect(service.solveCaptchaBase64('dummyBase64Data')).resolves.toBe(
      '6898',
    );
    expect(gateway.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: 'low',
        featureCode: CAPTCHA_FEATURE_CODE,
        maxTokens: 20,
        messages: [
          expect.objectContaining({
            role: 'user',
            content: expect.arrayContaining([
              {
                type: 'image_url',
                image_url: { url: 'data:image/png;base64,dummyBase64Data' },
              },
            ]),
          }),
        ],
      }),
    );
  });

  it('dùng tier cấu hình hợp lệ, bỏ qua tier lạ', async () => {
    gateway.complete.mockResolvedValue(answer('ab12'));
    await new InvoiceCaptchaSolverService(
      configWith('medium'),
      gateway,
    ).solveCaptchaBase64('x');
    await new InvoiceCaptchaSolverService(
      configWith('bogus'),
      gateway,
    ).solveCaptchaBase64('x');

    expect(gateway.complete.mock.calls[0][0].tier).toBe('medium');
    expect(gateway.complete.mock.calls[1][0].tier).toBe('low');
  });

  it('bỏ tiền tố data URI trước khi gửi', async () => {
    gateway.complete.mockResolvedValue(answer('ab12'));
    await service.solveCaptchaBase64(
      'data:image/jpeg;base64,AAAA',
      'image/jpeg',
    );

    const sent = gateway.complete.mock.calls[0][0];
    expect(sent.messages[0].content[1].image_url.url).toBe(
      'data:image/jpeg;base64,AAAA',
    );
  });

  it('giải từ buffer', async () => {
    gateway.complete.mockResolvedValue(answer('kL-89'));
    await expect(
      service.solveCaptchaImage(Buffer.from('image-binary-data')),
    ).resolves.toBe('kL89');
  });

  it('lỗi cấu hình gateway (503) thành CaptchaSolverConfigError', async () => {
    gateway.complete.mockRejectedValue(
      new ServiceUnavailableException('key bị từ chối'),
    );
    const err = await service.solveCaptchaBase64('x').catch((e) => e);

    expect(err).toBeInstanceOf(CaptchaSolverConfigError);
    expect(err.message).toContain('key bị từ chối');
  });

  it.each([
    new BadGatewayException('HTTP 500'),
    new GatewayTimeoutException('timeout'),
  ])(
    'lỗi tạm thời giữ Error thường, không phải lỗi cấu hình',
    async (error) => {
      gateway.complete.mockRejectedValue(error);
      const err = await service.solveCaptchaBase64('x').catch((e) => e);

      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(CaptchaSolverConfigError);
      expect(err.message).toContain(`AI captcha error: ${error.message}`);
    },
  );
});
