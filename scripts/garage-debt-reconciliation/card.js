(() => {
  const { LABELS, state, painters, change, verdictOf, sync } =
    createReviewStore();
  // Chỉ Đúng mới là chốt xong; Sai và Hỏi lại còn việc phải làm
  const STATUS = { OPEN: 'Chưa chốt', DOING: 'Đang xử lý', DONE: 'Đã chốt' };
  const statusOf = (a) =>
    ({ OK: 'DONE', WRONG: 'DOING', ASK: 'DOING' })[verdictOf(a)] || 'OPEN';
  const inGroup = (a, g) =>
    !g ||
    (a.dataset.g.split(' ').includes(g) &&
      (g !== 'TODO' || statusOf(a) !== 'DONE'));
  const fmt = (n) => Math.round(n).toLocaleString('vi-VN');
  const plain = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase();
  const cards = [...document.querySelectorAll('article')];
  const lines = new Map(
    [...document.querySelectorAll('#sum tbody tr')].map((r) => [
      r.dataset.for,
      r,
    ]),
  );
  const search = document.querySelector('[type=search]');
  const filters = { g: 'TODO', m: '' };
  const words = new Map(cards.map((a) => [a, plain(a.textContent)]));

  const refresh = () => {
    const q = plain(search.value.trim());
    const shown = cards.filter((a) => {
      const ok =
        inGroup(a, filters.g) &&
        (!filters.m || statusOf(a) === filters.m) &&
        `${words.get(a)} ${plain(state[a.dataset.key]?.note || '')}`.includes(
          q,
        );
      a.hidden = !ok;
      lines.get(a.id).hidden = !ok;
      return ok;
    });
    document.getElementById('shown').textContent = shown.length
      ? `Đang hiện ${shown.length} trong ${cards.length} phiếu.`
      : 'Không có phiếu nào khớp bộ lọc.';
    const foot = document.querySelectorAll('#sum tfoot .n');
    foot.forEach((td, i) => {
      const add = (f) =>
        shown.reduce(
          (t, a) => t + Number(lines.get(a.id).cells[i + 3].dataset[f] || 0),
          0,
        );
      const [v, over] = [add('v'), add('over')];
      td.textContent =
        i < 2
          ? fmt(v)
          : [v && `Thiếu ${fmt(v)}`, over && `Dư ${fmt(over)}`]
              .filter(Boolean)
              .join('\n');
    });
    document
      .querySelectorAll('[data-k]')
      .forEach((b) =>
        b.setAttribute('aria-pressed', filters[b.dataset.k] === b.dataset.f),
      );
  };
  const progress = () => {
    document.getElementById('progress').textContent =
      `Đã chốt ${cards.filter((a) => statusOf(a) === 'DONE').length}/${cards.length}`;
    // Số trên nút đổi theo lựa chọn vừa bấm
    document.querySelectorAll('[data-k]').forEach((b) => {
      const { k, f } = b.dataset;
      const n = cards.filter((a) =>
        k === 'g' ? inGroup(a, f) : !f || statusOf(a) === f,
      ).length;
      b.textContent = `${b.textContent.replace(/ \(\d+\)$/, '')} (${n})`;
    });
  };
  cards.forEach((a) => {
    const { key } = a.dataset;
    const note = a.querySelector('.note');
    const picks = [...a.querySelectorAll('[data-pick]')];
    const paint = () => {
      const v = verdictOf(a);
      picks.forEach((b) =>
        b.setAttribute('aria-pressed', b.dataset.pick === v),
      );
      a.querySelector('.seen').hidden = v !== 'SEEN';
      const st = statusOf(a);
      a.classList.toggle('done', st === 'DONE');
      const badge = a.querySelector('.st');
      badge.textContent = STATUS[st];
      badge.dataset.is = st;
      const td = lines.get(a.id).querySelector('.mine');
      td.replaceChildren(badge.cloneNode(true));
      if (LABELS[v] && st !== 'DONE') {
        const pick = document.createElement('small');
        pick.textContent = LABELS[v];
        td.append(pick);
      }
      const text = state[key]?.note || '';
      if (note.value !== text) note.value = text;
    };
    painters.push(paint);
    paint();
    picks.forEach((b) => {
      b.onclick = () => {
        change(
          key,
          { verdict: verdictOf(a) === b.dataset.pick ? '' : b.dataset.pick },
          0,
        );
        // Không lọc lại ngay: thẻ vừa chốt biến mất dưới tay sẽ dễ bấm nhầm thẻ kế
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
  search.oninput = refresh;
  document.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = () => {
      const { k, f } = b.dataset;
      filters[k] = f;
      // Phiếu đã chốt không có trong Cần xem: bỏ bộ lọc kia để khỏi ra danh sách trống
      if (filters.g === 'TODO' && filters.m === 'DONE')
        filters[k === 'm' ? 'g' : 'm'] = '';
      refresh();
    };
  });
  // Bật tắt tô màu, nhớ theo trình duyệt
  const toggle = document.getElementById('hl');
  const paintMarks = (on) => {
    document.body.classList.toggle('plain', !on);
    toggle.setAttribute('aria-pressed', on);
  };
  let marksOn = true;
  try {
    marksOn = localStorage.getItem('doi-soat-to-mau') !== '0';
  } catch {
    // Trình duyệt chặn lưu: dùng mặc định
  }
  paintMarks(marksOn);
  toggle.onclick = () => {
    marksOn = !marksOn;
    paintMarks(marksOn);
    try {
      localStorage.setItem('doi-soat-to-mau', marksOn ? '1' : '0');
    } catch {
      // Không lưu được thì chỉ đổi ở lần xem này
    }
  };
  // Thanh lọc cao thấp theo bề ngang màn hình: chừa đúng phần nó che
  const nav = document.querySelector('nav');
  new ResizeObserver(() => {
    document.documentElement.style.scrollPaddingTop = `${nav.offsetHeight + 12}px`;
  }).observe(nav);
  document.documentElement.style.scrollPaddingTop = `${nav.offsetHeight + 12}px`;
  const jump = () => {
    const a = document.getElementById(
      decodeURIComponent(location.hash.slice(1)),
    );
    if (!a) return;
    if (a.hidden) {
      filters.g = filters.m = search.value = '';
      refresh();
    }
    a.scrollIntoView();
  };
  addEventListener('hashchange', jump);
  progress();
  refresh();
  jump();
  sync();
})();
