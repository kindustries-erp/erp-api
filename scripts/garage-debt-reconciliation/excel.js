(() => {
  const { LABELS, state, painters, change, sync } = createReviewStore();
  const sheets = JSON.parse(document.getElementById('data').textContent);
  const $ = (s) => document.querySelector(s);
  const grid = $('#grid');
  const menu = $('#menu');
  const search = $('[type=search]');
  /** Hàng 1, 2 là tổng, hàng 3 tiêu đề, dữ liệu từ hàng 4: khớp số hàng của file Excel. */
  const FIRST = 4;
  const fmt = (n) => Math.round(n).toLocaleString('vi-VN');
  const plain = (s) =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase();
  const show = (c, v) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.format === 'money') return fmt(v);
    if (c.format === 'percent')
      return `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
    if (c.format === 'date')
      return String(v).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
    if (c.format === 'pick') return LABELS[state[v]?.verdict || ''];
    if (c.format === 'memo') return state[v]?.note || '';
    return String(v);
  };
  const numeric = (c) => ['money', 'percent', 'int'].includes(c.format);
  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  };

  // Mã ở sheet này trỏ sang hàng của sheet kia
  const byKey = new Map(sheets.map((s) => [s.key, s]));
  const at = (s, key) => s.columns.findIndex((c) => c.key === key);
  const index = new Map(
    sheets.map((s) => {
      const i = at(
        s,
        s.key === 'work' || s.key === 'info' ? 'caseCode' : 'code',
      );
      const rows = new Map();
      s.rows.forEach((r, n) => {
        if (r[i] && !rows.has(r[i])) rows.set(r[i], n);
      });
      return [s.key, rows];
    }),
  );
  const TARGET = {
    work: {
      caseCode: ['info'],
      voucherCode: ['cash'],
      statementCode: ['bank'],
      invoiceCode: ['out', 'in'],
    },
    info: { caseCode: ['work'] },
    cash: { cases: ['work'], usedBy: ['work'] },
    out: { usedBy: ['work'] },
    in: { usedBy: ['work'] },
    bank: { usedBy: ['work'] },
  };
  const links = (s, c, v) =>
    TARGET[s.key][c.key]
      ? String(v)
          .split(', ')
          .map((code) => {
            const key = TARGET[s.key][c.key].find((k) =>
              index.get(k).has(code),
            );
            return { code, key };
          })
      : [];

  let sheet = sheets[0];
  const views = new Map(
    sheets.map((s) => [
      s.key,
      {
        filters: new Map(),
        q: '',
        sort: null,
        order: s.rows.map((_, i) => i),
        cell: [0, Math.max(0, at(s, 'caseCode'), at(s, 'code'))],
        scroll: [0, 0],
      },
    ]),
  );
  const view = () => views.get(sheet.key);

  /** Hàng phụ của một khoản để trống Kết luận: khi lọc, sắp xếp thì lấy theo hàng đầu của khoản. */
  const verdictAt = at(sheets[0], 'verdict');
  const verdicts = [];
  sheets[0].rows.forEach((r, i) => {
    verdicts.push(r[verdictAt] ?? verdicts[i - 1] ?? null);
  });
  const valueOf = (s, n, j) =>
    s.key === 'work' && j === verdictAt ? verdicts[n] : s.rows[n][j];
  const label = (s, n, j) =>
    show(s.columns[j], valueOf(s, n, j)).trim() || '(trống)';
  const passes = (s, v, n, except = -1) =>
    [...v.filters].every(
      ([j, set]) => j === except || set.has(label(s, n, j)),
    ) &&
    (!v.q ||
      s.columns.some((c, j) => plain(show(c, s.rows[n][j])).includes(v.q)));

  const PX = 7.2;
  const NO = 46;
  const LETTER = 22;
  const TOTAL = 26;
  const HEAD = 42;

  function verdictClass(text) {
    if (text === 'Khớp') return 'ok';
    if (/Còn phải|Còn \d|chưa khớp/.test(text)) return 'bad';
    if (/dư|Thiếu/.test(text)) return 'warn';
    return 'none';
  }

  function cellNode(s, c, v, n, j) {
    const td = document.createElement('td');
    td.dataset.r = n;
    td.dataset.c = j;
    if (numeric(c)) td.classList.add('n');
    if (c.tone) td.classList.add(c.tone);
    if (c.format === 'pick' && v) {
      const select = el('select', { ariaLabel: 'Anh chốt' });
      ['', 'OK', 'WRONG', 'ASK'].forEach((k) =>
        select.append(el('option', { value: k, textContent: LABELS[k] })),
      );
      const paint = () => {
        const now = state[v]?.verdict || '';
        select.value = now === 'SEEN' ? '' : now;
        select.className = now;
      };
      select.onchange = () => {
        change(v, { verdict: select.value }, 0);
        paint();
      };
      td.append(select);
      td.paint = paint;
      paint();
      return td;
    }
    if (c.format === 'memo' && v) {
      const input = el('input', { ariaLabel: 'Ghi chú', maxLength: 2000 });
      const paint = () => {
        const text = state[v]?.note || '';
        if (input.value !== text) input.value = text;
      };
      input.oninput = () => change(v, { note: input.value }, 1000);
      td.append(input);
      td.paint = paint;
      paint();
      return td;
    }
    const text = c.format === 'pick' || c.format === 'memo' ? '' : show(c, v);
    if (c.format === 'money' && v < 0) td.classList.add('neg');
    if (v === 0) td.classList.add('zero');
    if (c.key === 'verdict' && text)
      td.classList.add(`v-${verdictClass(text)}`);
    const list = text ? links(s, c, v) : [];
    if (list.some((x) => x.key)) {
      list.forEach((x, i) => {
        if (i) td.append(', ');
        td.append(
          x.key
            ? el('a', {
                href: `#${x.key}/${index.get(x.key).get(x.code) + FIRST}`,
                textContent: x.code,
                title: `Sang sheet ${byKey.get(x.key).name}`,
              })
            : x.code,
        );
      });
    } else td.textContent = text;
    return td;
  }

  /** Mỗi sheet dựng một lần, sau đó chỉ ẩn hiện hàng. */
  const built = new Map();
  function build(s) {
    const table = el('table');
    const narrow = matchMedia('(max-width: 700px)').matches;
    const codeAt = Math.max(0, at(s, 'caseCode'), at(s, 'code'));
    const frozen = s.key === 'cash' ? at(s, 'code') : codeAt;
    const left = [NO];
    s.columns.forEach((c) => left.push(left.at(-1) + Math.round(c.width * PX)));
    const freeze = (node, j) => {
      if (j > frozen || narrow) return;
      node.classList.add('fz');
      if (j === frozen) node.classList.add('edge');
      node.style.left = `${left[j]}px`;
    };
    table.style.width = `${left.at(-1)}px`;
    const group = el('colgroup');
    group.append(el('col', { style: `width:${NO}px` }));
    s.columns.forEach((c) =>
      group.append(el('col', { style: `width:${Math.round(c.width * PX)}px` })),
    );
    const head = el('thead');
    const line = (top, height, no) => {
      const tr = el('tr');
      tr.style.height = `${height}px`;
      const th = el('th', { className: 'no', textContent: no });
      th.style.top = `${top}px`;
      tr.append(th);
      head.append(tr);
      return (node, j) => {
        node.style.top = `${top}px`;
        freeze(node, j);
        tr.append(node);
      };
    };
    let add = line(0, LETTER, '');
    s.columns.forEach((c, j) =>
      add(el('th', { className: 'letter', textContent: c.letter }), j),
    );
    const parts = s.split ? ['Thu', 'Chi'] : [null];
    const totals = [];
    parts.forEach((part, p) => {
      add = line(LETTER + p * TOTAL, TOTAL, p + 1);
      s.columns.forEach((c, j) => {
        const td = el('th', { className: `total${numeric(c) ? ' n' : ''}` });
        if (j === codeAt)
          td.textContent = part ? `Tổng ${part.toLowerCase()}` : 'Tổng';
        else if (c.sum) totals.push({ td, j, part });
        add(td, j);
      });
    });
    add = line(LETTER + parts.length * TOTAL, HEAD, 3);
    const filterButtons = s.columns.map((c, j) => {
      const button = el('button', {
        type: 'button',
        className: 'filter',
        textContent: '▾',
        ariaLabel: `Lọc ${c.header}`,
      });
      button.onclick = (e) => {
        e.stopPropagation();
        openMenu(s, j, button);
      };
      const th = el(
        'th',
        { className: 'head' },
        el('span', { textContent: c.header }),
        button,
      );
      if (c.key === 'stt') button.hidden = true;
      add(th, j);
      return button;
    });
    const caseAt = s.key === 'work' ? at(s, 'caseCode') : -1;
    const rows = s.rows.map((r, n) => {
      const tr = el('tr');
      if (caseAt >= 0 && n && r[caseAt] !== s.rows[n - 1][caseAt])
        tr.className = 'case';
      tr.append(el('th', { className: 'no', textContent: n + FIRST }));
      s.columns.forEach((c, j) => {
        const td = cellNode(s, c, r[j], n, j);
        freeze(td, j);
        tr.append(td);
      });
      return tr;
    });
    const body = el('tbody');
    body.append(...rows);
    table.append(group, head, body);
    const paints = rows.flatMap((tr) =>
      [...tr.cells].filter((td) => td.paint).map((td) => td.paint),
    );
    return {
      table,
      body,
      rows,
      totals,
      filterButtons,
      paints,
      frozenLeft: narrow ? NO : left[frozen + 1],
      headHeight: LETTER + parts.length * TOTAL + HEAD,
    };
  }

  function refresh() {
    const v = view();
    const { rows, totals, filterButtons } = built.get(sheet.key);
    const splitAt = sheet.split ? at(sheet, sheet.split) : -1;
    const sums = totals.map(() => 0);
    let count = 0;
    sheet.rows.forEach((r, n) => {
      const ok = passes(sheet, v, n);
      rows[n].hidden = !ok;
      if (!ok) return;
      count += 1;
      const side = splitAt < 0 ? null : String(r[splitAt] ?? '').slice(0, 3);
      totals.forEach((t, i) => {
        if (t.part === side) sums[i] += Number(r[t.j]) || 0;
      });
    });
    totals.forEach((t, i) => (t.td.textContent = fmt(sums[i])));
    filterButtons.forEach((b, j) => {
      b.classList.toggle('on', v.filters.has(j) || v.sort?.[0] === j);
    });
    const narrowed = v.filters.size || v.q;
    $('#clear').hidden = !narrowed && !v.sort;
    $('#shown').textContent = narrowed
      ? `${count} trong ${sheet.rows.length} hàng`
      : `${count} hàng`;
  }

  function reorder() {
    const v = view();
    const { body, rows } = built.get(sheet.key);
    v.order = sheet.rows.map((_, i) => i);
    if (v.sort) {
      const [j, up] = v.sort;
      const c = sheet.columns[j];
      const num = numeric(c);
      v.order.sort((a, b) => {
        const [x, y] = [valueOf(sheet, a, j), valueOf(sheet, b, j)];
        // Ô trống luôn ở cuối như Excel
        if (x === null || y === null)
          return (x === null) - (y === null) || a - b;
        const by = num
          ? x - y
          : String(x).localeCompare(String(y), 'vi', { numeric: true });
        return (up ? by : -by) || a - b;
      });
    }
    body.append(...v.order.map((n) => rows[n]));
  }

  function select(n, j, { scroll = true, write = true } = {}) {
    const { rows, frozenLeft, headHeight } = built.get(sheet.key);
    grid
      .querySelectorAll('.sel, .selrow')
      .forEach((x) => x.classList.remove('sel', 'selrow'));
    const c = sheet.columns[j];
    if (!rows[n] || !c) return;
    view().cell = [n, j];
    const td = rows[n].cells[j + 1];
    td.classList.add('sel');
    rows[n].classList.add('selrow');
    $('#ref').textContent = `${c.letter}${n + FIRST}`;
    $('#full').textContent =
      `${c.header}: ${show(c, sheet.rows[n][j]) || '(trống)'}`;
    if (write) history.replaceState(null, '', `#${sheet.key}/${n + FIRST}`);
    if (!scroll) return;
    const [box, cell] = [
      grid.getBoundingClientRect(),
      td.getBoundingClientRect(),
    ];
    if (!td.classList.contains('fz')) {
      if (cell.left < box.left + frozenLeft)
        grid.scrollLeft -= box.left + frozenLeft - cell.left;
      else if (cell.right > box.left + grid.clientWidth)
        grid.scrollLeft += cell.right - box.left - grid.clientWidth;
    }
    if (cell.top < box.top + headHeight)
      grid.scrollTop -= box.top + headHeight - cell.top;
    else if (cell.bottom > box.top + grid.clientHeight)
      grid.scrollTop += cell.bottom - box.top - grid.clientHeight;
  }

  function open(key, n) {
    const next = byKey.get(key) || sheets[0];
    if (built.has(sheet.key)) view().scroll = [grid.scrollLeft, grid.scrollTop];
    sheet = next;
    if (!built.has(sheet.key)) built.set(sheet.key, build(sheet));
    closeMenu();
    const v = view();
    grid.replaceChildren(built.get(sheet.key).table);
    search.value = v.q;
    document
      .querySelectorAll('nav button')
      .forEach((b) =>
        b.setAttribute('aria-selected', b.dataset.sheet === sheet.key),
      );
    grid.scrollTo(...v.scroll);
    if (n >= 0 && n < sheet.rows.length) {
      // Được dẫn tới một hàng đang bị lọc mất thì bỏ lọc
      if (!passes(sheet, v, n)) {
        v.filters.clear();
        v.q = search.value = '';
      }
      v.cell = [n, v.cell[1]];
    }
    refresh();
    if (sheet.rows.length) select(...v.cell, { scroll: n >= 0, write: false });
    else {
      $('#ref').textContent = '';
      $('#full').textContent = 'Sheet này không có dòng nào';
    }
  }

  function closeMenu() {
    menu.hidden = true;
  }
  function openMenu(s, j, button) {
    const v = view();
    const c = s.columns[j];
    const values = new Map();
    s.rows.forEach((_, n) => {
      if (!passes(s, v, n, j)) return;
      const text = label(s, n, j);
      const old = values.get(text);
      if (old) old.count += 1;
      else values.set(text, { count: 1, raw: valueOf(s, n, j) });
    });
    const list = [...values].sort(([a, x], [b, y]) =>
      numeric(c)
        ? (x.raw ?? Infinity) - (y.raw ?? Infinity)
        : c.format === 'date'
          ? String(x.raw).localeCompare(String(y.raw))
          : a.localeCompare(b, 'vi', { numeric: true }),
    );
    const chosen = new Set(v.filters.get(j) || values.keys());
    const sortBy = (up) => () => {
      v.sort = [j, up];
      reorder();
      refresh();
      closeMenu();
    };
    const boxes = list.map(([text, { count }]) => {
      const input = el('input', {
        type: 'checkbox',
        checked: chosen.has(text),
      });
      input.onchange = () => {
        if (input.checked) chosen.add(text);
        else chosen.delete(text);
        syncAll();
      };
      const row = el(
        'label',
        {},
        input,
        el('span', { textContent: text }),
        el('small', { textContent: count }),
      );
      return { text, input, row };
    });
    const all = el('input', { type: 'checkbox' });
    const visible = () => boxes.filter((b) => !b.row.hidden);
    const syncAll = () => {
      const on = visible().filter((b) => b.input.checked).length;
      all.checked = on > 0 && on === visible().length;
      all.indeterminate = on > 0 && on < visible().length;
    };
    all.onchange = () => {
      visible().forEach((b) => {
        b.input.checked = all.checked;
        if (all.checked) chosen.add(b.text);
        else chosen.delete(b.text);
      });
    };
    const find = el('input', {
      type: 'search',
      placeholder: 'Tìm giá trị',
      ariaLabel: 'Tìm giá trị',
    });
    find.oninput = () => {
      const q = plain(find.value.trim());
      boxes.forEach((b) => (b.row.hidden = !plain(b.text).includes(q)));
      syncAll();
    };
    const apply = el('button', {
      type: 'button',
      className: 'main',
      textContent: 'Lọc',
    });
    apply.onclick = () => {
      // Đang gõ tìm thì chỉ lấy các giá trị thấy được, giống Excel
      const picked = find.value.trim()
        ? visible()
            .filter((b) => b.input.checked)
            .map((b) => b.text)
        : [...chosen].filter((t) => values.has(t));
      if (picked.length === values.size) v.filters.delete(j);
      else v.filters.set(j, new Set(picked));
      refresh();
      closeMenu();
    };
    const clear = el('button', {
      type: 'button',
      textContent: 'Bỏ lọc cột này',
    });
    clear.onclick = () => {
      v.filters.delete(j);
      refresh();
      closeMenu();
    };
    menu.replaceChildren(
      el(
        'div',
        { className: 'row' },
        el('button', {
          type: 'button',
          textContent: 'Tăng dần',
          onclick: sortBy(true),
        }),
        el('button', {
          type: 'button',
          textContent: 'Giảm dần',
          onclick: sortBy(false),
        }),
      ),
      find,
      el(
        'div',
        { className: 'list' },
        el('label', {}, all, el('span', { textContent: 'Chọn tất cả' })),
        ...boxes.map((b) => b.row),
      ),
      el('div', { className: 'row' }, apply, clear),
    );
    syncAll();
    menu.hidden = false;
    const at = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(at.right - 40, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${at.bottom + 4}px`;
    find.focus();
  }

  sheets.forEach((s) => {
    const b = el('button', { type: 'button', textContent: s.name });
    b.setAttribute('role', 'tab');
    b.dataset.sheet = s.key;
    b.append(el('small', { textContent: s.rows.length }));
    b.onclick = () => {
      if (s === sheet) return;
      history.pushState(null, '', `#${s.key}`);
      open(s.key);
    };
    $('nav').append(b);
  });
  let typing = 0;
  search.oninput = () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      view().q = plain(search.value.trim());
      refresh();
    }, 150);
  };
  $('#clear').onclick = () => {
    const v = view();
    v.filters.clear();
    v.q = search.value = '';
    v.sort = null;
    reorder();
    refresh();
  };
  grid.addEventListener('click', (e) => {
    const td = e.target.closest('td');
    if (td && !e.target.closest('a'))
      select(Number(td.dataset.r), Number(td.dataset.c), { scroll: false });
  });
  grid.addEventListener('scroll', closeMenu);
  grid.addEventListener('keydown', (e) => {
    if (e.target !== grid || !sheet.rows.length) return;
    const step = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Enter: [1, 0],
      Tab: null,
    }[e.key];
    if (!step) return;
    e.preventDefault();
    const [n, j] = view().cell;
    const { rows } = built.get(sheet.key);
    const shown = view().order.filter((i) => !rows[i].hidden);
    const row = shown[shown.indexOf(n) + step[0]] ?? n;
    const col = Math.max(0, Math.min(sheet.columns.length - 1, j + step[1]));
    select(row, col);
  });
  addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());
  addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !e.target.closest('#menu, .filter')) closeMenu();
  });
  const fromHash = () => {
    const [key, row] = location.hash.slice(1).split('/');
    open(key, row ? Number(row) - FIRST : -1);
  };
  addEventListener('hashchange', fromHash);
  painters.push(() => built.forEach((b) => b.paints.forEach((p) => p())));
  fromHash();
  sync();
})();
