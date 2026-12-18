import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

import type { DigitCaptchaOcrService as OcrService } from './digit-captcha-ocr.service';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '__fixtures__', name));

describe('DigitCaptchaOcrService (model thật)', () => {
  let ocr: OcrService;

  beforeAll(() => {
    // Binary onnxruntime trả Float32Array của realm chính, khác sandbox của Jest.
    // Dùng chung constructor trước khi nạp onnxruntime để kiểm tra instanceof khớp.
    globalThis.Float32Array = runInThisContext('Float32Array');
    jest.isolateModules(() => {
      const mod = require('./digit-captcha-ocr.service') as {
        DigitCaptchaOcrService: new () => OcrService;
      };
      ocr = new mod.DigitCaptchaOcrService();
    });
  });

  it.each([
    ['vinfast-c01.png', '8035'],
    ['vinfast-c10.png', '9789'],
    ['vinfast-c20.png', '6028'],
  ])('đọc đúng %s', async (file, expected) => {
    await expect(ocr.recognize(fixture(file))).resolves.toBe(expected);
  });

  it.each([
    ['vinfast-c02.png', '6634'],
    ['vinfast-c05.png', '1641'],
  ])('ảnh khó %s: thiếu số chứ không đọc sai đủ 4 số', async (file, truth) => {
    const text = await ocr.recognize(fixture(file));
    expect(text.length).toBeLessThan(4);
    expect(truth).toContain(text.slice(-2));
  });

  it('ảnh không phải PNG thì trả chuỗi rỗng', async () => {
    await expect(ocr.recognize(Buffer.from('not-an-image'))).resolves.toBe('');
  });
});
