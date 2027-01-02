/**
 * Dựng `vbaProject.bin` cho file .xlsm từ `ThisWorkbook.cls`, theo đặc tả MS-OVBA.
 * Chỉ ghi mã nguồn, không ghi p-code: Excel tự biên dịch khi mở.
 * Chạy lại sau khi sửa macro: `bun scripts/spreadsheet-vba/build.ts`.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

import { writeCompoundFile } from './compound-file';

const OUTPUT = join(
  __dirname,
  '../../src/v2/core/engines/spreadsheet/assets/spreadsheet-highlight.vba.ts',
);
const PROJECT_ID = '{7B1F0C52-5D3E-4B7A-9C61-2E8A4D90F317}';
/** Nhiều nhất cho một chunk chỉ gồm literal token (MS-OVBA 2.4.1). */
const MAX_LITERAL_CHUNK = 3600;

const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const ansi = (s: string) => Buffer.from(s, 'latin1');
const wide = (s: string) => Buffer.from(s, 'utf16le');
const record = (id: number, data: Buffer = Buffer.alloc(0)) =>
  Buffer.concat([u16(id), u32(data.length), data]);

/** CompressedContainer: mỗi chunk là literal token, cờ 0x00 trước mỗi 8 byte. */
function compress(data: Buffer): Buffer {
  const parts: Buffer[] = [Buffer.from([0x01])];
  for (let at = 0; at < data.length; at += 4096) {
    const chunk = data.subarray(at, at + 4096);
    if (chunk.length > MAX_LITERAL_CHUNK) {
      throw new Error(
        'Macro quá dài cho một chunk literal; cần nén copy token',
      );
    }
    const tokens: Buffer[] = [];
    for (let i = 0; i < chunk.length; i += 8) {
      tokens.push(Buffer.from([0x00]), chunk.subarray(i, i + 8));
    }
    const body = Buffer.concat(tokens);
    parts.push(u16((body.length + 2 - 3) | 0xb000), body);
  }
  return Buffer.concat(parts);
}

/** Data Encryption (MS-OVBA 2.4.3.2), seed cố định để kết quả dựng lại giống hệt. */
function encrypt(data: Buffer, seed = 0x5a): string {
  const key = [...PROJECT_ID].reduce((a, c) => a + c.charCodeAt(0), 0) & 0xff;
  const out = [seed, seed ^ 2, seed ^ key];
  let plain = key;
  let enc1 = seed ^ key;
  let enc2 = seed ^ 2;
  const push = (byte: number) => {
    const e = byte ^ ((enc2 + plain) & 0xff);
    out.push(e);
    enc2 = enc1;
    enc1 = e;
    plain = byte;
  };
  for (let i = 0; i < (seed & 6) / 2; i += 1) push(7);
  [...u32(data.length), ...data].forEach(push);
  return Buffer.from(out).toString('hex').toUpperCase();
}

const attributes = (name: string, clsid: string) =>
  [
    `Attribute VB_Name = "${name}"`,
    `Attribute VB_Base = "0{${clsid}-0000-0000-C000-000000000046}"`,
    'Attribute VB_GlobalNameSpace = False',
    'Attribute VB_Creatable = False',
    'Attribute VB_PredeclaredId = True',
    'Attribute VB_Exposed = True',
    'Attribute VB_TemplateDerived = False',
    'Attribute VB_Customizable = True',
    '',
  ].join('\r\n');

const source = readFileSync(
  join(__dirname, 'ThisWorkbook.cls'),
  'latin1',
).replace(/\r?\n/g, '\r\n');
const modules = [
  {
    name: 'ThisWorkbook',
    code: attributes('ThisWorkbook', '00020819') + source,
  },
  { name: 'Sheet1', code: attributes('Sheet1', '00020820') },
];

const dir = Buffer.concat([
  record(0x0001, u32(1)),
  record(0x0002, u32(0x0409)),
  record(0x0014, u32(0x0409)),
  record(0x0003, u16(1252)),
  record(0x0004, ansi('VBAProject')),
  record(0x0005),
  record(0x0040),
  record(0x0006),
  record(0x003d),
  record(0x0007, u32(0)),
  record(0x0008, u32(0)),
  Buffer.concat([u16(0x0009), u32(4), u32(1361024421), u16(6)]),
  record(0x000c),
  record(0x003c),
  record(0x000f, u16(modules.length)),
  record(0x0013, u16(0xffff)),
  ...modules.flatMap(({ name }) => [
    record(0x0019, ansi(name)),
    record(0x0047, wide(name)),
    record(0x001a, ansi(name)),
    record(0x0032, wide(name)),
    record(0x001c),
    record(0x0048),
    record(0x0031, u32(0)),
    record(0x001e, u32(0)),
    record(0x002c, u16(0xffff)),
    record(0x0022),
    record(0x002b),
  ]),
  record(0x0010),
]);

const project = [
  `ID="${PROJECT_ID}"`,
  ...modules.map(({ name }) => `Document=${name}/&H00000000`),
  'Name="VBAProject"',
  'HelpContextID="0"',
  'VersionCompatible32="393222000"',
  `CMG="${encrypt(u32(0))}"`,
  `DPB="${encrypt(Buffer.from([0x00]))}"`,
  `GC="${encrypt(Buffer.from([0xff]))}"`,
  '',
  '[Host Extender Info]',
  '&H00000001={3832D640-CF90-11CF-8E43-00A0C911005A};VBE;&H00000000',
  '',
  '[Workspace]',
  ...modules.map(({ name }) => `${name}=0, 0, 0, 0, C`),
  '',
].join('\r\n');

const projectWm = Buffer.concat([
  ...modules.flatMap(({ name }) => [ansi(`${name}\0`), wide(`${name}\0`)]),
  u16(0),
]);

const bin = writeCompoundFile([
  {
    name: 'VBA',
    children: [
      { name: 'dir', data: compress(dir) },
      {
        name: '_VBA_PROJECT',
        data: Buffer.from([0xcc, 0x61, 0xff, 0xff, 0, 0, 0]),
      },
      ...modules.map(({ name, code }) => ({
        name,
        data: compress(ansi(code)),
      })),
    ],
  },
  { name: 'PROJECT', data: ansi(project) },
  { name: 'PROJECTwm', data: projectWm },
]);
writeFileSync(
  OUTPUT,
  `/* Tự sinh bằng \`bun scripts/spreadsheet-vba/build.ts\` từ \`ThisWorkbook.cls\`. Không sửa tay. */
export const SPREADSHEET_HIGHLIGHT_VBA_BASE64 =
  '${bin.toString('base64')}';
`,
);
console.log(`vbaProject.bin: ${bin.length} byte`);
