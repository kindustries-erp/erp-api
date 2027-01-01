(() => {
  const { LABELS, state, painters, change, verdictOf, decided, sync } =
    createReviewStore();
  const fmt = (n) => Math.round(n).toLocaleString('vi-VN');
  const plain = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase();

  // Bảng đang mở và phiếu đang ghim nằm ở cuối link (#saoke/GR-...), nên tải lại hoặc gửi link vẫn giữ
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const pinBar = document.getElementById('pinned');
  const ofCase = (r, code) => r.dataset.case.split(' ').includes(code);
  const caseRows = () => [...document.querySelectorAll('#phieu tbody tr')];
  const tables = {};
  const spots = {};
  let tab = tabs[0].dataset.tab;
  let pinned = '';
  let pageTop = 0;

  const remember = () =>
    history.replaceState(
      null,
      '',
      `#${tab}${pinned ? `/${encodeURIComponent(pinned)}` : ''}`,
    );
  const restoreSpot = () => {
    const box = document.querySelector(`#${tab} .wide`);
    if (box && !pinned) box.scrollTo(...(spots[tab] || [0, 0]));
  };
  const openTab = (id) => {
    tab = id;
    tabs.forEach((x) => x.setAttribute('aria-selected', x.dataset.tab === id));
    document
      .querySelectorAll('section')
      .forEach((s) => s.classList.toggle('on', s.id === id));
    restoreSpot();
    remember();
  };
  const pin = (code) => {
    if (code && !pinned) pageTop = scrollY;
    const wasPinned = pinned;
    pinned = code;
    document.body.classList.toggle('pinning', !!code);
    pinBar.hidden = !code;
    Object.values(tables).forEach((t) => t.refresh());
    tabs.forEach((b) => {
      const n = document.querySelectorAll(
        `#${b.dataset.tab} tbody tr:not([hidden])`,
      ).length;
      b.textContent = b.dataset.title + (code ? ` (${n})` : '');
    });
    if (code) {
      const row = caseRows().find((r) => r.dataset.case === code);
      const at = (i) => row.cells[i].dataset.v;
      pinBar.querySelector('strong').textContent = [code, at(4), at(5)]
        .filter(Boolean)
        .join(', ');
      const list = stepList();
      const i = list.indexOf(code);
      pinBar.querySelector('[data-step="-1"]').disabled = i <= 0;
      pinBar.querySelector('[data-step="1"]').disabled = i >= list.length - 1;
    } else if (wasPinned) {
      restoreSpot();
      scrollTo(0, pageTop);
    }
    remember();
  };
  /** Phiếu trước, phiếu sau đi theo thứ tự và bộ lọc đang đặt ở bảng Phiếu dịch vụ. */
  const stepList = () =>
    caseRows()
      .filter((r) => r.dataset.case === pinned || tables.phieu.passes(r))
      .map((r) => r.dataset.case);
  tabs.forEach((b) => (b.onclick = () => openTab(b.dataset.tab)));
  pinBar.querySelectorAll('[data-step]').forEach((b) => {
    b.onclick = () => {
      const list = stepList();
      const next = list[list.indexOf(pinned) + Number(b.dataset.step)];
      if (next) pin(next);
    };
  });
  pinBar.querySelector('[data-unpin]').onclick = () => pin('');

  document.querySelectorAll('section').forEach((sec) => {
    const body = sec.querySelector('tbody');
    if (!body) return;
    const rows = [...body.rows];
    const search = sec.querySelector('[type=search]');
    const filters = {};
    const box = sec.querySelector('.wide');
    box.onscroll = () => {
      if (!pinned && sec.id === tab)
        spots[sec.id] = [box.scrollLeft, box.scrollTop];
    };
    const text = new Map(
      rows.map((r) => [
        r,
        plain(
          [...r.cells].map((c) => (c.dataset.v ? c.textContent : '')).join(' '),
        ),
      ]),
    );

    const tagged = (r, v) => r.dataset.t.split(' ').includes(v);
    const matches = {
      g: (r, v) => r.dataset.g === v,
      m: (r, v) => (v === 'TODO' ? !decided(r) : verdictOf(r) === v.slice(3)),
    };
    const passes = (r) => {
      const note = plain(state[r.dataset.key]?.note || '');
      return (
        Object.entries(filters).every(([k, v]) =>
          (matches[k] || tagged)(r, v),
        ) && `${text.get(r)} ${note}`.includes(plain(search.value.trim()))
      );
    };

    const refresh = () => {
      rows.forEach((r) => {
        r.hidden = pinned ? !ofCase(r, pinned) : !passes(r);
      });
      const shown = rows.filter((r) => !r.hidden).length;
      const narrowed = search.value.trim() || Object.keys(filters).length;
      sec.querySelector('.shown').textContent = narrowed
        ? `Đang hiện ${shown} dòng`
        : '';
      const none = sec.querySelector('.none');
      none.hidden = shown > 0;
      box.hidden = !shown;
      none.textContent = !pinned
        ? 'Không có dòng nào khớp bộ lọc.'
        : sec.id === 'saoke'
          ? `Phiếu ${pinned} không có dòng nào ở bảng này. Bảng chỉ đưa vào phiếu có hoặc cần hóa đơn; các phiếu thu khác xem ở cột Các phiếu thu của bảng Phiếu dịch vụ.`
          : `Phiếu ${pinned} không có dòng nào ở bảng này.`;
      // Bảng Công nợ có cả thu và trả: cộng riêng, không gộp hai chiều
      const visible = rows.filter((r) => !r.hidden);
      const sides = [
        ['Thu ', visible.filter((r) => r.dataset.dir === 'RECEIVABLE')],
        ['Trả ', visible.filter((r) => r.dataset.dir === 'PAYABLE')],
      ].filter(([, list]) => list.length);
      const groups = sides.length ? sides : [['', visible]];
      const add = (list, i, field) =>
        list.reduce((t, r) => t + Number(r.cells[i].dataset[field] || 0), 0);
      sec.querySelectorAll('[data-sum]').forEach((td) => {
        td.textContent = groups
          .map(
            ([name, list]) =>
              name + fmt(add(list, Number(td.dataset.sum), 'v')),
          )
          .join('\n');
      });
      sec.querySelectorAll('[data-gap]').forEach((td) => {
        const i = Number(td.dataset.gap);
        td.textContent = groups
          .map(
            ([name, list]) =>
              `${name}${name ? 'thiếu' : 'Thiếu'} ${fmt(add(list, i, 'short'))}, dư ${fmt(add(list, i, 'over'))}`,
          )
          .join('\n');
      });
    };

    const plainTable = !sec.querySelector('.note');
    const progress = () => {
      if (plainTable) return;
      sec.querySelector('.progress').textContent =
        `Đã chốt ${rows.filter(decided).length}/${rows.length}`;
    };
    // Bảng để tra không có ô chốt
    (plainTable ? [] : rows).forEach((r) => {
      const { key } = r.dataset;
      const note = r.querySelector('.note');
      const picks = [...r.querySelectorAll('[data-pick]')];
      const paint = () => {
        const verdict = verdictOf(r);
        picks.forEach((b) =>
          b.setAttribute('aria-pressed', b.dataset.pick === verdict),
        );
        r.querySelector('.seen').hidden = verdict !== 'SEEN';
        r.classList.toggle('done', decided(r));
        const text = state[key]?.note || '';
        if (note.value !== text) note.value = text;
      };
      painters.push(paint);
      paint();
      picks.forEach((b) => {
        b.onclick = () => {
          change(
            key,
            { verdict: verdictOf(r) === b.dataset.pick ? '' : b.dataset.pick },
            0,
          );
          // Không lọc lại ngay: dòng vừa chốt biến mất dưới tay sẽ dễ bấm nhầm dòng kế
          paint();
          progress();
        };
      });
      note.oninput = () => change(key, { note: note.value }, 1000);
    });
    painters.push(() => {
      progress();
      refresh();
    });

    tables[sec.id] = { refresh, passes };
    search.oninput = refresh;
    sec.querySelectorAll('[data-f]').forEach((b) => {
      b.onclick = () => {
        const { k, f } = b.dataset;
        if (!k) Object.keys(filters).forEach((x) => delete filters[x]);
        else if (filters[k] === f) delete filters[k];
        else filters[k] = f;
        sec.querySelectorAll('[data-f]').forEach((x) => {
          const on = x.dataset.k
            ? filters[x.dataset.k] === x.dataset.f
            : !Object.keys(filters).length;
          x.setAttribute('aria-pressed', on);
        });
        refresh();
      };
    });

    sec.querySelectorAll('[data-sort]').forEach((b) => {
      b.onclick = () => {
        const th = b.parentElement;
        const i = Number(b.dataset.sort);
        const up = th.getAttribute('aria-sort') !== 'ascending';
        sec
          .querySelectorAll('th[aria-sort]')
          .forEach((x) => x.setAttribute('aria-sort', 'none'));
        th.setAttribute('aria-sort', up ? 'ascending' : 'descending');
        const money = th.classList.contains('n');
        rows.sort((a, z) => {
          const [x, y] = [a.cells[i].dataset.v, z.cells[i].dataset.v];
          return (
            (up ? 1 : -1) *
            (money ? Number(x) - Number(y) : x.localeCompare(y, 'vi'))
          );
        });
        body.append(...rows);
      };
    });

    body.addEventListener('click', (e) => {
      const code = e.target.closest('.pin');
      if (code) {
        pin(pinned ? '' : code.dataset.pin);
        return;
      }
      const check = e.target.closest('.ck');
      if (!check) return;
      const why = check.closest('td').querySelector('.why');
      const same = !why.hidden && why.textContent === check.title;
      why.textContent = check.title;
      why.hidden = same;
    });

    sec.querySelector('[data-csv]').onclick = () => {
      // Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức
      const cell = (v) =>
        `"${String(v)
          .replace(/^([=+\-@])/, "'$1")
          .replace(/"/g, '""')}"`;
      const head = [...sec.querySelectorAll('thead th')].map((x) =>
        cell(x.textContent),
      );
      const lines = rows
        .filter((r) => !r.hidden)
        .map((r) => {
          return [...r.cells]
            .map((c) => {
              if (c.querySelector('.pick')) return cell(LABELS[verdictOf(r)]);
              const note = c.querySelector('.note');
              return cell(
                note
                  ? note.value
                  : (c.dataset.text ?? c.dataset.v ?? c.textContent),
              );
            })
            .join(',');
        });
      const url = URL.createObjectURL(
        new Blob(['\ufeff' + [head.join(','), ...lines].join('\r\n')], {
          type: 'text/csv',
        }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sec.id}-${document.body.dataset.page.split(':')[1]}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    progress();
    refresh();
  });
  const [startTab, startCase] = location.hash.slice(1).split('/');
  if (tabs.some((b) => b.dataset.tab === startTab)) openTab(startTab);
  try {
    const code = decodeURIComponent(startCase || '');
    if (caseRows().some((r) => r.dataset.case === code)) pin(code);
  } catch {
    /* link hỏng: bỏ qua phiếu ghim */
  }
  sync();
})();
