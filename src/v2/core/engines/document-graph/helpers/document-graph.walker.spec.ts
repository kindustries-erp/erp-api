import type {
  DocumentGraphReader,
  GraphNode,
} from '../contracts/document-graph.contract';
import {
  DOCUMENT_GRAPH_CONCURRENCY,
  walkDocumentGraph,
} from './document-graph.walker';

const node = (id: string): GraphNode => ({
  id,
  docType: 'INVOICE',
  docNo: id,
  title: id,
});
const link = (a: string, b: string) => ({
  id: [a, b].sort().join('-'),
  source: a,
  target: b,
  relationType: 'NET_OFF' as const,
});

/** Chuỗi n0 - n1 - n2 - n3 - n4, mỗi nút trả cả hai hàng xóm. */
const chain = () => {
  const expand = jest.fn((current: GraphNode) => {
    const i = Number(current.id.slice(1));
    const near = [i - 1, i + 1]
      .filter((x) => x >= 0 && x <= 4)
      .map((x) => `n${x}`);
    return Promise.resolve({
      nodes: near.map(node),
      edges: near.map((id) => link(current.id, id)),
    });
  });
  const reader: DocumentGraphReader = {
    root: (id) => Promise.resolve(node(id)),
    expand,
  };
  return { reader, expand };
};

describe('walkDocumentGraph', () => {
  it('dừng ở 3 chặng, không lặp nút hay cạnh', async () => {
    const { reader, expand } = chain();
    const graph = await walkDocumentGraph(reader, 'n0');
    expect(graph?.nodes.map((n) => [n.id, n.depth])).toEqual([
      ['n0', 0],
      ['n1', 1],
      ['n2', 2],
      ['n3', 3],
    ]);
    expect(graph?.edges.map((e) => [e.id, e.isTransitive])).toEqual([
      ['n0-n1', false],
      ['n1-n2', true],
      ['n2-n3', true],
    ]);
    expect(expand).toHaveBeenCalledTimes(3);
  });

  it('giữ isTransitive do bộ đọc đặt và bỏ cạnh thiếu đầu', async () => {
    const graph = await walkDocumentGraph(
      {
        root: (id) => Promise.resolve(node(id)),
        expand: (current) =>
          Promise.resolve(
            current.id === 'a'
              ? {
                  nodes: [node('b')],
                  edges: [
                    { ...link('a', 'b'), isTransitive: true },
                    link('a', 'thieu'),
                  ],
                }
              : { nodes: [], edges: [] },
          ),
      },
      'a',
    );
    expect(graph?.edges).toEqual([
      expect.objectContaining({ id: 'a-b', isTransitive: true }),
    ]);
  });

  it('mở cùng lúc có giới hạn, kết quả vẫn theo thứ tự nút', async () => {
    const children = Array.from({ length: 10 }, (_, i) => `c${i}`);
    let running = 0;
    let peak = 0;
    const graph = await walkDocumentGraph(
      {
        root: (id) => Promise.resolve(node(id)),
        expand: async (current) => {
          if (current.id === 'a')
            return {
              nodes: children.map(node),
              edges: children.map((id) => link('a', id)),
            };
          peak = Math.max(peak, ++running);
          // Nút đứng trước xong sau, để lộ lỗi nếu gộp theo thứ tự hoàn thành.
          const wait = 10 - Number(current.id.slice(1));
          await new Promise((done) => setTimeout(done, wait));
          running--;
          const leaf = `x${current.id}`;
          return { nodes: [node(leaf)], edges: [link(current.id, leaf)] };
        },
      },
      'a',
      2,
    );
    expect(peak).toBe(DOCUMENT_GRAPH_CONCURRENCY);
    expect(graph?.nodes.map((n) => n.id)).toEqual([
      'a',
      ...children,
      ...children.map((id) => `x${id}`),
    ]);
  });

  it('không có chứng từ gốc thì trả null', async () => {
    const reader = { root: () => Promise.resolve(null), expand: jest.fn() };
    await expect(walkDocumentGraph(reader, 'x')).resolves.toBeNull();
    expect(reader.expand).not.toHaveBeenCalled();
  });
});
