import type JSZip from 'jszip';

/** Đọc, sửa các phần XML trong gói .xlsx do exceljs sinh ra. */

export const decodeXml = (v: string) =>
  v
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

export async function readPackageText(
  zip: JSZip,
  path: string,
): Promise<string> {
  const file = zip.file(path);
  if (!file) throw new Error(`Thiếu phần '${path}' trong file xlsx.`);
  return file.async('string');
}

/** Tên sheet → đường dẫn part worksheet (qua workbook.xml + workbook.xml.rels). */
export async function resolveSheetPath(
  zip: JSZip,
  sheetName: string,
): Promise<string> {
  const workbook = await readPackageText(zip, 'xl/workbook.xml');
  const rels = await readPackageText(zip, 'xl/_rels/workbook.xml.rels');

  const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*>/g)]
    .map((m) => m[0])
    .find((tag) => {
      const name = /\bname="([^"]*)"/.exec(tag)?.[1];
      return name !== undefined && decodeXml(name) === sheetName;
    });
  if (!sheetTag) throw new Error(`Không tìm thấy sheet '${sheetName}'.`);

  const rId = /\br:id="([^"]*)"/.exec(sheetTag)?.[1];
  const relTag = [...rels.matchAll(/<Relationship\b[^>]*>/g)]
    .map((m) => m[0])
    .find((tag) => /\bId="([^"]*)"/.exec(tag)?.[1] === rId);
  const target = relTag && /\bTarget="([^"]*)"/.exec(relTag)?.[1];
  if (!target)
    throw new Error(`Không tìm thấy quan hệ của sheet '${sheetName}'.`);

  const clean = target.replace(/^\/?(xl\/)?/, '');
  return `xl/${clean}`;
}

export const encodeXml = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function nextRelId(relsXml: string): string {
  const used = [...relsXml.matchAll(/\bId="rId(\d+)"/g)].map((m) => +m[1]);
  return `rId${used.length ? Math.max(...used) + 1 : 1}`;
}

export function addContentTypes(
  xml: string,
  overrides: [string, string][],
): string {
  const add = overrides
    .filter(([part]) => !xml.includes(`PartName="${part}"`))
    .map(
      ([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`,
    )
    .join('');
  return xml.replace('</Types>', `${add}</Types>`);
}
