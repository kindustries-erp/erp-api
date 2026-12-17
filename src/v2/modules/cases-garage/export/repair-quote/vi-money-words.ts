const DIGITS = [
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

/** Đọc nhóm 3 chữ số; `inner` là nhóm không cao nhất nên hàng trăm bằng 0 vẫn đọc "không trăm". */
function group(n: number, inner: boolean): string[] {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out: string[] = [];
  if (h > 0) out.push(DIGITS[h], 'trăm');
  else if (inner) out.push('không', 'trăm');
  if (t === 0) {
    if (u > 0) {
      if (h > 0 || inner) out.push('lẻ');
      out.push(DIGITS[u]);
    }
    return out;
  }
  if (t === 1) out.push('mười');
  else out.push(DIGITS[t], 'mươi');
  if (u === 0) return out;
  if (u === 1 && t > 1) out.push('mốt');
  else if (u === 5) out.push('lăm');
  else out.push(DIGITS[u]);
  return out;
}

/** Số tiền bằng chữ tiếng Việt (phần nguyên, kết thúc "đồng"); số không dương trả về "". Khớp bản in phía web. */
export function viMoneyWords(value: number): string {
  const amount = Math.floor(Number(value));
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const groups: number[] = [];
  for (let rest = amount; rest > 0; rest = Math.floor(rest / 1000)) {
    groups.push(rest % 1000);
  }
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (!groups[i]) continue;
    words.push(...group(groups[i], i < groups.length - 1));
    if (SCALES[i]) words.push(SCALES[i]);
  }
  const text = words.join(' ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} đồng`;
}
