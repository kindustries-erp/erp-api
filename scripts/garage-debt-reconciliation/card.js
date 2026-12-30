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
      const v = verdictOf(a);
      const ok =
        (!filters.g || a.dataset.g.split(' ').includes(filters.g)) &&
        (!filters.m ||
          (filters.m === 'TODO' ? !decided(a) : v === filters.m)) &&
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
      `Đã chốt ${cards.filter(decided).length}/${cards.length}`;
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
      a.classList.toggle('done', decided(a));
      const td = lines.get(a.id).querySelector('.mine');
      td.textContent = LABELS[v];
      td.dataset.is = v;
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
      filters[k] = k === 'm' && filters.m === f ? '' : f;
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
