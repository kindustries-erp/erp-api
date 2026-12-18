import { PNG } from 'pngjs';

/** Chiều cao ảnh đầu vào model ddddocr `common_old` (giữ tỉ lệ khung). */
export const OCR_INPUT_HEIGHT = 64;

/**
 * Chỉ số của 10 chữ số trong bộ ký tự 8210 lớp của model `common_old` (lấy từ ddddocr 1.6.1).
 * Chỉ số 0 là ký tự trống CTC.
 */
export const DIGIT_CLASS_INDEX: Readonly<Record<number, string>> = {
  78: '2',
  409: '7',
  2879: '9',
  4410: '1',
  5806: '4',
  5961: '6',
  6749: '0',
  6977: '5',
  6979: '8',
  7721: '3',
};

export interface OcrInput {
  data: Float32Array;
  width: number;
  height: number;
}

export const isPng = (buf: Buffer) =>
  buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47;

const sinc = (x: number) => {
  if (x === 0) return 1;
  const px = x * Math.PI;
  return Math.sin(px) / px;
};
const lanczos = (x: number) => (x > -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0);
const clip = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Hệ số Lanczos-3 theo cách Pillow tính (`ImagingResample`). */
function lanczosCoeffs(inSize: number, outSize: number) {
  const scale = inSize / outSize;
  const filterScale = Math.max(scale, 1);
  const support = 3 * filterScale;
  return Array.from({ length: outSize }, (_, xx) => {
    const center = (xx + 0.5) * scale;
    const min = Math.max(0, Math.trunc(center - support + 0.5));
    const max = Math.min(inSize, Math.trunc(center + support + 0.5));
    const raw = Array.from({ length: max - min }, (_, k) =>
      lanczos((k + min - center + 0.5) / filterScale),
    );
    const sum = raw.reduce((a, b) => a + b, 0);
    return { min, w: raw.map((v) => (sum ? v / sum : 0)) };
  });
}

/** Đổi kích thước một kênh 8 bit: ngang trước, dọc sau, làm tròn sau mỗi lượt như Pillow. */
function resizeChannel(
  src: Float64Array,
  w: number,
  h: number,
  ow: number,
  oh: number,
) {
  const ch = lanczosCoeffs(w, ow);
  const cv = lanczosCoeffs(h, oh);
  const tmp = new Float64Array(ow * h);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < ow; x += 1) {
      const c = ch[x];
      let s = 0;
      for (let k = 0; k < c.w.length; k += 1)
        s += src[y * w + c.min + k] * c.w[k];
      tmp[y * ow + x] = clip(s);
    }
  const out = new Float64Array(ow * oh);
  for (let y = 0; y < oh; y += 1) {
    const c = cv[y];
    for (let x = 0; x < ow; x += 1) {
      let s = 0;
      for (let k = 0; k < c.w.length; k += 1)
        s += tmp[(c.min + k) * ow + x] * c.w[k];
      out[y * ow + x] = clip(s);
    }
  }
  return out;
}

/**
 * Tiền xử lý giống ddddocr: phủ nền trắng lên ảnh RGBA, đổi cao 64 bằng Lanczos,
 * chuyển xám theo công thức Pillow, chuẩn hóa về [0, 1].
 */
export function preprocessCaptchaPng(buf: Buffer): OcrInput {
  const { width: w, height: h, data } = PNG.sync.read(buf);
  const channels = [0, 1, 2].map((c) => {
    const out = new Float64Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const a = data[i * 4 + 3] / 255;
      out[i] = Math.round(data[i * 4 + c] * a + 255 * (1 - a));
    }
    return out;
  });
  const height = OCR_INPUT_HEIGHT;
  const width = Math.trunc(w * (height / h));
  const [r, g, b] = channels.map((ch) =>
    resizeChannel(ch, w, h, width, height),
  );
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i += 1)
    out[i] = ((r[i] * 19595 + g[i] * 38470 + b[i] * 7471 + 0x8000) >> 16) / 255;
  return { data: out, width, height };
}

/**
 * Giải mã CTC tham lam cho đầu ra `[T, 1, C]` hoặc `[1, T, C]`: argmax trên mọi lớp,
 * bỏ lặp liền kề và ký tự trống, rồi chỉ giữ chữ số.
 */
export function decodeCtcDigits(
  data: Float32Array,
  dims: readonly number[],
): string {
  const [d0, d1, classes] = dims;
  const steps = d1 === 1 ? d0 : d1;
  let prev = -1;
  let text = '';
  for (let t = 0; t < steps; t += 1) {
    const base = t * classes;
    let best = 0;
    let bestVal = -Infinity;
    for (let k = 0; k < classes; k += 1) {
      const v = data[base + k];
      if (v > bestVal) {
        bestVal = v;
        best = k;
      }
    }
    if (best !== prev && best !== 0) text += DIGIT_CLASS_INDEX[best] ?? '';
    prev = best;
  }
  return text;
}
