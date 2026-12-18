import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

import {
  decodeCtcDigits,
  isPng,
  OCR_INPUT_HEIGHT,
  preprocessCaptchaPng,
} from './captcha-image.helper';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '__fixtures__', name));

describe('captcha-image.helper', () => {
  it('nhận diện PNG theo magic byte', () => {
    expect(isPng(fixture('vinfast-c01.png'))).toBe(true);
    expect(isPng(Buffer.from('GIF89a........'))).toBe(false);
  });

  it('đổi ảnh 80x30 về cao 64, giữ tỉ lệ, giá trị trong [0, 1]', () => {
    const out = preprocessCaptchaPng(fixture('vinfast-c01.png'));
    expect(out.height).toBe(OCR_INPUT_HEIGHT);
    expect(out.width).toBe(170);
    expect(out.data).toHaveLength(170 * 64);
    expect(Math.min(...out.data)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...out.data)).toBeLessThanOrEqual(1);
  });

  it('phủ nền trắng lên vùng trong suốt', () => {
    const png = new PNG({ width: 4, height: 2 });
    png.data.fill(0);
    const out = preprocessCaptchaPng(PNG.sync.write(png));
    expect(out.data.every((v) => v === 1)).toBe(true);
  });

  it('giải mã CTC: bỏ lặp, bỏ ký tự trống, bỏ ký tự không phải số', () => {
    const classes = 8000;
    // bước: '8','8',blank,'8','0', lớp lạ (100), '3'
    const steps = [6979, 6979, 0, 6979, 6749, 100, 7721];
    const data = new Float32Array(steps.length * classes);
    steps.forEach((k, t) => (data[t * classes + k] = 1));
    expect(decodeCtcDigits(data, [steps.length, 1, classes])).toBe('8803');
    expect(decodeCtcDigits(data, [1, steps.length, classes])).toBe('8803');
  });
});
