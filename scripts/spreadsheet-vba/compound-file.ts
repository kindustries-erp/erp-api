/** Ghi Compound File (MS-CFB v3) nhỏ: mọi stream dưới 4096 byte, tổng dưới 8 KB. Đủ cho một dự án VBA ngắn. */
export interface CompoundNode {
  name: string;
  /** Có `children` là thư mục, có `data` là stream. */
  data?: Buffer;
  children?: CompoundNode[];
}

const SECTOR = 512;
const MINI = 64;
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
const NONE = 0xffffffff;

interface Entry {
  node: CompoundNode;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

/** Thứ tự tên của MS-CFB: ngắn trước, cùng độ dài thì so chữ hoa. */
const byCfbName = (a: CompoundNode, b: CompoundNode) => {
  const [x, y] = [a.name.toUpperCase(), b.name.toUpperCase()];
  return x.length - y.length || (x < y ? -1 : 1);
};

const pad = (data: Buffer, size: number, fill = 0) =>
  Buffer.concat([
    data,
    Buffer.alloc((size - (data.length % size)) % size, fill),
  ]);

const words = (values: number[], count: number) => {
  const out = Buffer.alloc(count * 4, 0xff);
  values.forEach((v, i) => out.writeUInt32LE(v, i * 4));
  return out;
};

export function writeCompoundFile(children: CompoundNode[]): Buffer {
  const entries: Entry[] = [];
  const miniFat: number[] = [];
  const miniStream: Buffer[] = [];

  const store = (data: Buffer) => {
    if (data.length >= 4096) throw new Error('Stream quá lớn');
    const start = miniFat.length;
    const count = Math.ceil(data.length / MINI);
    for (let i = 1; i < count; i += 1) miniFat.push(start + i);
    miniFat.push(END);
    miniStream.push(pad(data, MINI));
    return start;
  };
  const add = (node: CompoundNode): number => {
    const index = entries.length;
    const entry: Entry = {
      node,
      left: NONE,
      right: NONE,
      child: NONE,
      start: 0,
      size: 0,
    };
    entries.push(entry);
    if (node.data) {
      entry.start = store(node.data);
      entry.size = node.data.length;
    } else entry.child = tree([...(node.children ?? [])].sort(byCfbName));
    return index;
  };
  /** Cây nhị phân cân bằng từ danh sách đã xếp. */
  const tree = (nodes: CompoundNode[]): number => {
    if (!nodes.length) return NONE;
    const mid = nodes.length >> 1;
    const index = add(nodes[mid]);
    entries[index].left = tree(nodes.slice(0, mid));
    entries[index].right = tree(nodes.slice(mid + 1));
    return index;
  };
  add({ name: 'Root Entry', children });
  if (miniFat.length > SECTOR / 4) throw new Error('Quá nhiều dữ liệu');

  const body = pad(Buffer.concat(miniStream), SECTOR);
  const directorySectors = Math.ceil(entries.length / 4);
  const miniFatAt = 1 + directorySectors;
  const bodyAt = miniFatAt + 1;
  const bodySectors = body.length / SECTOR;
  Object.assign(entries[0], {
    start: bodyAt,
    size: miniFat.length * MINI,
  });

  const chain = (start: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      i === count - 1 ? END : start + i + 1,
    );
  const fat = [
    FAT_SECTOR,
    ...chain(1, directorySectors),
    END,
    ...chain(bodyAt, bodySectors),
  ];
  if (fat.length > SECTOR / 4) throw new Error('Quá nhiều dữ liệu');

  const directory = Buffer.alloc(directorySectors * SECTOR);
  for (let i = 0; i < directorySectors * 4; i += 1) {
    const at = i * 128;
    const e = entries[i];
    directory.writeUInt32LE(e?.left ?? NONE, at + 68);
    directory.writeUInt32LE(e?.right ?? NONE, at + 72);
    directory.writeUInt32LE(e?.child ?? NONE, at + 76);
    if (!e) continue;
    const name = Buffer.from(`${e.node.name}\0`, 'utf16le');
    name.copy(directory, at);
    directory.writeUInt16LE(name.length, at + 64);
    directory[at + 66] = i === 0 ? 5 : e.node.data ? 2 : 1;
    directory[at + 67] = 1;
    directory.writeUInt32LE(e.start, at + 116);
    directory.writeUInt32LE(e.size, at + 120);
  }

  const header = Buffer.alloc(SECTOR, 0xff);
  header.fill(0, 0, 76);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(header);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44);
  header.writeUInt32LE(1, 48);
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(miniFatAt, 60);
  header.writeUInt32LE(1, 64);
  header.writeUInt32LE(END, 68);
  header.writeUInt32LE(0, 76);

  return Buffer.concat([
    header,
    words(fat, SECTOR / 4),
    directory,
    words(miniFat, SECTOR / 4),
    body,
  ]);
}
