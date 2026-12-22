import { Injectable, Logger } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as ort from 'onnxruntime-node';

import {
  decodeCtcDigits,
  isPng,
  preprocessCaptchaPng,
} from './captcha-image.helper';

export const DIGIT_CAPTCHA_MODEL_PATH = join(
  __dirname,
  'assets',
  'ddddocr-common-old.onnx',
);

/**
 * Đọc captcha chữ số bằng model ddddocr chạy cục bộ (onnxruntime-node, CPU), không gọi dịch vụ ngoài.
 * Nạp model lần đầu khi cần rồi giữ lại. Trả chuỗi chữ số đọc được; người gọi tự kiểm độ dài.
 */
@Injectable()
export class DigitCaptchaOcrService {
  private readonly logger = new Logger(DigitCaptchaOcrService.name);
  private session: Promise<ort.InferenceSession> | null = null;
  protected readonly modelPath: string = DIGIT_CAPTCHA_MODEL_PATH;

  async recognize(image: Buffer): Promise<string> {
    if (!isPng(image)) return '';
    const input = preprocessCaptchaPng(image);
    const session = await this.getSession();
    const tensor = new ort.Tensor('float32', input.data, [
      1,
      1,
      input.height,
      input.width,
    ]);
    const output = await session.run({ [session.inputNames[0]]: tensor });
    const result = output[session.outputNames[0]];
    return decodeCtcDigits(result.data as Float32Array, result.dims);
  }

  private getSession(): Promise<ort.InferenceSession> {
    if (!this.session) {
      this.session = readFile(this.modelPath)
        .then((model) =>
          ort.InferenceSession.create(model, {
            logSeverityLevel: 3,
            intraOpNumThreads: 1,
            interOpNumThreads: 1,
          }),
        )
        .catch((err: unknown) => {
          this.session = null;
          this.logger.error(`Không nạp được model OCR captcha: ${String(err)}`);
          throw err;
        });
    }
    return this.session;
  }
}
