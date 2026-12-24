/* 批注画笔：在页面上随便画、旁边写意见，一键复制成图。单个文件，不联网，没有依赖。 */
(() => {
  if (window.__pen) return void window.__pen(); // 已经在这个页面上了，再点一次收藏就是停笔、接着画
  if (!document.body) return alert('画笔用不了：这不是网页。可以改用系统截图。');
  const NS = 'http://www.w3.org/2000/svg';
  // 头一个是默认色。图解里常见红、橙、绿、蓝，很少见品红，不容易和图里的线混在一起
  const COLORS = { 品红: '#e32ba6', 红: '#e5252a', 绿: '#12a150', 蓝: '#1677ff', 黑: '#111111', 白: '#ffffff' };
  const MAX_EDGE = 1600; // 图片最长边。再大，多数模型会自己缩小，字反而看不清
  const MAX_PART = 1450; // 一段画面最高多少，给标题和意见留出位置
  const FAR = 200; // 同一条意见的两笔隔得比这远，就当成两处，各截各的
  const TOP = 2147483000; // 画笔的几层从这里往上叠：笔迹、接笔的透明层、意见、输入框、工具条、大图
  const TEXT = '#1f2328';
  const SANS = 'system-ui,"Segoe UI","Microsoft YaHei","PingFang SC",sans-serif';
  const FONT = `600 14px/1.45 ${SANS}`;

  // 文件名前面带上两层文件夹，AI 才分得清是哪个 index.html；个人目录以上的部分不写进图里
  const PATH = decodeURIComponent(location.pathname).replace(/^(\/[a-z]:)?\/(Users|home)\/[^/]+/i, '').split('/').filter(Boolean);
  const WHERE = PATH.slice(-3).join('/') || location.host;

  // 页面原有的全部元素。标注靠序号记住自己画在哪个元素上，刷新后序号不变
  const els = [...document.querySelectorAll('*')];
  const order = new Map(els.map((e, i) => [e, i]));

  // 内容有变化就换一个存放位置，AI 改完页面后旧标注不会错位地留在新页面上。折叠块开着还是收着不算变化
  const MINE = `pen:notes:${location.pathname}:`;
  const KEY = MINE + hash(document.body.innerHTML.replaceAll(' open=""', ''));
  // 本地网页共用一份存储空间，存满了新标注就存不进去，所以 30 天没动过的清掉
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith('pen:') && !(parseInt(localStorage[k]) > Date.now() - 30 * 864e5)) localStorage.removeItem(k);
  }
  const kept = localStorage.getItem(KEY);

  // 每条意见：{ color, text, at: 文字离最后一笔左下角多远, strokes: 若干笔 }；每一笔：{ p: 经过的点, on: 画在哪几块内容上 }
  let notes = kept ? JSON.parse(kept.slice(kept.indexOf(' '))) : [];
  let color = localStorage.getItem('pen-color') || COLORS.品红;
  let cur = -1; // 正在写第几条，-1 表示没有
  const past = []; // 每改一步之前存一份，撤销就是退回去
  let mark = 0; // 正在写的这条开始之前，past 有多长
  let shots = []; // 刚生成的图：{ blob, url, done: 复制过没有 }
  let timer = 0;

  /** 一段文字的指纹 */
  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  /** 把一个数限制在 a 和 b 之间 */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** 一个颜色看起来有多亮，0 到 255 */
  const bright = (c) => [0.3, 0.6, 0.1].reduce((n, k, i) => n + k * parseInt(c.slice(1 + i * 2, 3 + i * 2), 16), 0);

  /** 在这个颜色上面写字，用黑的还是白的 */
  const onColor = (c) => (bright(c) > 150 ? '#111' : '#fff');

  /** 很黑或很白的颜色要描一圈反色的细边，不然黑笔画在深色页面上、白笔画在白底上就看不见；别的颜色不用 */
  const rim = (c) => (bright(c) < 50 ? '#fff' : bright(c) > 215 ? '#444' : '');

  /** 建一个元素，顺手设好样式和内容 */
  const el = (tag, css, text = '') => {
    const e = document.createElement(tag);
    e.style.cssText = css && (css.startsWith('all:') ? css : `all:unset;${css}`); // 先抹掉页面自己写的样式，比如给 svg、div 统一加的边距，不然会画偏
    e.textContent = text;
    return e;
  };

  // ---------- 界面 ----------
  // 全部挂在 html 上，不放进 body，免得受页面自己排版的影响。带 data-pen 的几样，截图时去掉
  const layer = el('div', 'all:initial;position:absolute;left:0;top:0;width:0;height:0;pointer-events:none');
  layer.id = 'pen-layer';
  const marks = el('div', 'display:block'); // 笔迹、编号、意见
  const pad = el('div', `all:initial;position:fixed;inset:0;z-index:${TOP + 1};cursor:crosshair;touch-action:none;display:none`);
  const box = el('div', `position:absolute;z-index:${TOP + 3};box-sizing:border-box;align-items:flex-end;width:304px;border:2px solid;border-radius:9px;background:light-dark(#fff,#2b2b2b);color:light-dark(#1b1b1b,#f2f2f2);font:14px/1.5 ${SANS};box-shadow:0 4px 18px #0004;color-scheme:light dark;pointer-events:auto;display:none`);
  const input = el('textarea', `flex:1;box-sizing:border-box;min-width:0;max-height:150px;padding:6px 0 6px 10px;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;field-sizing:content;resize:none;cursor:text`); // 字多了自己变高
  input.rows = 1;
  input.placeholder = '写意见，回车确定';
  const hint = el('style', '', '#pen-layer textarea::placeholder{color:light-dark(#6b6b6b,#a8a8a8)!important;opacity:1!important}'); // 提示文字的颜色只能这样写
  const drop = el('button', 'flex:none;padding:6px 11px;color:light-dark(#6b6b6b,#a8a8a8);cursor:pointer', '删除');
  const THIN = 'inset 0 0 0 1px #fff9'; // 黑色放在深色工具条上，要有一圈细边才看得见
  const PANEL = `border-radius:12px;background:${TEXT};color:#fff;box-shadow:0 6px 24px #0006;pointer-events:auto`;
  const dock = el('div', `all:initial;position:fixed;right:18px;bottom:18px;z-index:${TOP + 4};display:flex;flex-direction:column;align-items:flex-end;gap:8px;font:14px ${SANS};pointer-events:none`);
  const tip = el('div', `${PANEL};display:none;padding:9px 14px;max-width:min(640px,calc(100vw - 64px))`);
  const palette = el('div', `${PANEL};display:none;gap:9px;padding:10px`);
  const bar = el('div', `${PANEL};display:flex;align-items:center;gap:4px;padding:6px`);
  const big = el('img', `all:initial;position:fixed;left:12px;top:12px;z-index:${TOP + 5};max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);border-radius:8px;box-shadow:0 10px 50px #000a;pointer-events:none;display:none`);
  for (const e of [pad, box, dock, big]) e.dataset.pen = 'ui';
  box.append(hint, input, drop);
  layer.append(marks, box);
  dock.append(tip, palette, bar);

  // ---------- 标注跟着内容走 ----------

  /** 一块内容现在的位置。收在折叠块里看不见的，用包着它的那一块代替 */
  function rectOf(e) {
    while (!e.checkVisibility() && e.parentElement) e = e.parentElement;
    const r = e.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  }

  /** 直接放着文字的方块 */
  function textBoxes() {
    const found = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      let e = walk.currentNode.parentElement;
      if (!walk.currentNode.data.trim() || e.closest('svg,script,style')) continue;
      while (/^(inline|contents)/.test(getComputedStyle(e).display)) e = e.parentElement;
      found.add(e);
    }
    return [...found].filter((e) => e.checkVisibility());
  }

  /** 标注能跟着走的小块：一段字、一格表格、一张图 */
  function pieces() {
    const list = [...textBoxes(), ...document.querySelectorAll('svg,img,video,canvas,iframe,embed')].filter((e) => order.has(e) && e.checkVisibility());
    return (list.length ? list : [document.body]).map((e) => ({ i: order.get(e), ...rectOf(e) }));
  }

  /** 离这一点最近的一块；几块都盖着它时取最小的 */
  function near(list, [x, y]) {
    let best = { d: Infinity };
    for (const r of list) {
      const d = Math.hypot(x - clamp(x, r.x, r.x + r.w), y - clamp(y, r.y, r.y + r.h));
      if (d < best.d || (d === best.d && r.w * r.h < best.r.w * best.r.h)) best = { d, r };
    }
    return best.r;
  }

  /** 一段文字里的第 o 个字现在在哪 */
  function charRect(node, o) {
    const g = document.createRange();
    g.setStart(node, o);
    g.setEnd(node, o + 1);
    const r = g.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  }

  /** 方块 e 里离某一点最近的字：第 n 段文字的第 o 个，现在在哪。太远就不算 */
  function charNear(e, [x, y]) {
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let best = { d: 40 };
    for (let n = 0; walk.nextNode(); n++) {
      for (let o = 0; o < walk.currentNode.length; o++) {
        const r = charRect(walk.currentNode, o);
        const d = Math.hypot(r.x + r.w / 2 - x, r.y + r.h / 2 - y);
        if (r.w && d < best.d) best = { d, n, o, x: r.x, y: r.y };
      }
    }
    return 'n' in best ? best : null;
  }

  /** 一笔画完，记下它画在哪几块内容上、那几块当时在哪。窗口变宽变窄、重新排版以后，才知道该挪到哪 */
  function pin(p) {
    const b = boundsOf([p]);
    const mid = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    const all = pieces();
    const close = all.filter((r) => r.y < b.y1 + 400 && r.y + r.h > b.y0 - 400); // 只看附近的，长页面上松手才不会顿一下
    const list = close.length ? close : all;
    const home = near(list, mid);
    // 圈的是一段话里的几个字：整笔跟着正中间那个字走
    if (els[home.i].localName !== 'svg' && b.y1 - b.y0 < 90 && b.x1 - b.x0 < home.w * 0.6) {
      const c = charNear(els[home.i], mid);
      if (c) return { i: home.i, n: c.n, o: c.o, x: c.x, y: c.y };
    }
    // 别的：每个点各跟着离它最近的那块走，图缩小了，圈也跟着缩小
    return [...new Set(p.map((q) => near(list, q)))];
  }

  /** 这一笔现在该画在哪 */
  function place({ p, on }) {
    if (!Array.isArray(on)) {
      const walk = document.createTreeWalker(els[on.i], NodeFilter.SHOW_TEXT);
      for (let k = 0; k <= on.n; k++) walk.nextNode();
      if (!(walk.currentNode.length > on.o)) return p; // 页面自己把这段字改了，没法跟，留在原处
      const r = els[on.i].checkVisibility() ? charRect(walk.currentNode, on.o) : rectOf(els[on.i]);
      return p.map(([x, y]) => [x + r.x - on.x, y + r.y - on.y]);
    }
    const now = new Map(on.map((r) => [r, rectOf(els[r.i])]));
    /** 块里面的按比例缩放，块外面的保持原来的距离 */
    const move = (v, a, w, a2, w2) => { const k = clamp(v, a, a + w); return a2 + (w ? ((k - a) / w) * w2 : 0) + v - k; };
    return p.map((q) => {
      const r = near(on, q);
      const t = now.get(r);
      return [move(q[0], r.x, r.w, t.x, t.w), move(q[1], r.y, r.h, t.y, t.h)];
    });
  }

  /** 全部标注现在的样子：笔迹换成现在的位置 */
  const placed = () => notes.map((n) => ({ ...n, strokes: n.strokes.map(place) }));

  /** 几笔合起来的外框 */
  function boundsOf(strokes) {
    const p = strokes.flat();
    const xs = p.map((q) => q[0]);
    const ys = p.map((q) => q[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  /** 把一条意见的笔画按远近分成几处，每处从上到下挨着 */
  function spots(n) {
    const out = [];
    for (const s of [...n.strokes].sort((p, q) => boundsOf([p]).y0 - boundsOf([q]).y0)) {
      if (out.length && boundsOf([s]).y0 - boundsOf(out.at(-1)).y1 < FAR) out.at(-1).push(s);
      else out.push([s]);
    }
    return out;
  }

  // ---------- 画出来 ----------

  /** 一笔画成一小块 svg，只占笔迹那么大：几笔隔得很远时，也不会让浏览器去处理一整页 */
  function ink(p, c) {
    const b = boundsOf([p]);
    const svg = document.createElementNS(NS, 'svg');
    // 半透明：什么底色上都看得见，压住的字也还认得出来
    svg.setAttribute('style', `all:unset;position:absolute;left:${b.x0 - 6}px;top:${b.y0 - 6}px;width:${b.x1 - b.x0 + 12}px;height:${b.y1 - b.y0 + 12}px;overflow:visible;z-index:${TOP};opacity:.8`);
    const dot = p.length < 2; // 只点了一下，画成一个圆点
    const points = (dot ? [p[0], p[0]] : p).map(([x, y]) => `${(x - b.x0 + 6).toFixed(1)},${(y - b.y0 + 6).toFixed(1)}`).join(' ');
    /** 画一条线 */
    const line = (stroke, width) => {
      const e = document.createElementNS(NS, 'polyline');
      e.setAttribute('points', points);
      e.setAttribute('style', `all:unset;fill:none;stroke:${stroke};stroke-width:${width};stroke-linecap:round;stroke-linejoin:round`);
      svg.append(e);
    };
    if (rim(c)) line(rim(c), dot ? 12.5 : 6);
    line(c, dot ? 10 : 3.5);
    return svg;
  }

  /** 画出全部标注 */
  function render() {
    marks.textContent = '';
    for (const [i, n] of placed().entries()) {
      marks.append(...n.strokes.map((p) => ink(p, n.color)));
      for (const spot of spots(n)) {
        const first = n.strokes.find((s) => spot.includes(s)); // 编号挨着这一处先画的那笔，箭头会把外框拉得很大
        const b = boundsOf([first]);
        const gap = first.length > 1 ? 13 : 24;
        const num = el('b', `position:absolute;z-index:${TOP + 2};left:${Math.max(2, b.x0 - gap)}px;top:${Math.max(2, b.y0 - gap)}px;width:21px;height:21px;border-radius:50%;background:${n.color};color:${onColor(n.color)};text-align:center;font:600 13px/21px ${SANS};pointer-events:auto;cursor:pointer${rim(n.color) && `;box-shadow:0 0 0 1px ${rim(n.color)}`}`, i + 1);
        num.onclick = () => edit(i);
        marks.append(num);
      }
      if (i === cur || !n.text) continue;
      const b = boundsOf([n.strokes.at(-1)]);
      const tag = el('div', `position:absolute;z-index:${TOP + 2};top:${b.y1 + n.at[1]}px;box-sizing:border-box;width:max-content;max-width:300px;padding:2px 8px;color-scheme:light dark;border:1px solid light-dark(#c2c2c2,#555);border-radius:6px;background:light-dark(#fff,#2b2b2b);color:light-dark(#1b1b1b,#f2f2f2);white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 ${SANS};pointer-events:auto;cursor:move;user-select:none`);
      tag.append(el('b', `margin-right:6px;font-weight:700;color:${rim(n.color) ? 'inherit' : n.color}`, i + 1), n.text);
      tag.dataset.pen = 'ui'; // 复制的图里不放它，意见改列在图下面，不挡内容
      tag.title = '点一下改字或删掉，按住能拖开';
      tag.onpointerdown = (e) => grab(e, i, tag);
      marks.append(tag);
      tag.style.left = `${clamp(b.x0 + n.at[0], 4, document.documentElement.clientWidth - tag.offsetWidth - 4)}px`;
    }
  }

  /** 存一份，刷新后还在。这个页面改动以前的旧标注用不上了，顺手清掉 */
  function save() {
    for (const k of Object.keys(localStorage)) if (k.startsWith(MINE) && k !== KEY) localStorage.removeItem(k);
    if (!notes.length) return localStorage.removeItem(KEY);
    if (!store(KEY, `${Date.now()} ${JSON.stringify(notes)}`)) say('存不下了，这些标注刷新后会丢，请先复制');
  }

  /** 往浏览器里存一样东西；空间满了返回 false */
  function store(k, v) {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  }

  /** 标注变了：重画、存一份，之前生成的图作废 */
  function changed() {
    for (const s of shots) URL.revokeObjectURL(s.url);
    shots = [];
    hush();
    render();
    save();
  }

  // ---------- 写、改、删、撤销 ----------

  /** 改之前先留一份，撤销时退回来 */
  const keep = () => past.push(JSON.stringify(notes));

  /** 开始写第 i 条。从这里到写完的几步，最后合成一步 */
  function begin(i) {
    commit();
    mark = past.length;
    keep();
    cur = i;
  }

  /** 收下输入框里的话；空着也收，只留笔迹 */
  function commit() {
    if (cur < 0) return;
    notes[cur].text = input.value.trim();
    finish();
  }

  /** 一条写完、改完或删掉：中间的几步合成一步，撤销时一次退回 */
  function finish() {
    const was = past[mark];
    past.length = mark;
    if (was !== JSON.stringify(notes)) past.push(was);
    close();
    changed();
  }

  /** 收起输入框 */
  function close() {
    cur = -1;
    input.value = '';
    box.style.display = 'none';
  }

  /** 改第 i 条：把原来的话放回输入框 */
  function edit(i) {
    begin(i);
    input.value = notes[i].text;
    render();
    ask();
  }

  /** 输入框放在笔迹下面；下面放不下就放上面，怎么都不出屏幕，也不压住工具条 */
  function ask() {
    const n = placed()[cur];
    const b = boundsOf([n.strokes.at(-1)]);
    box.style.display = 'flex';
    box.style.borderColor = rim(n.color) ? 'light-dark(#333,#ddd)' : n.color; // 黑笔、白笔的边框可能和底色一样，改用看得见的灰
    const low = scrollY + innerHeight - 78 - box.offsetHeight;
    let y = b.y1 + n.at[1];
    if (y > low) y = b.y0 - box.offsetHeight - 8;
    box.style.left = `${clamp(b.x0 + n.at[0], scrollX + 8, scrollX + document.documentElement.clientWidth - box.offsetWidth - 8)}px`;
    box.style.top = `${clamp(y, scrollY + 8, low)}px`;
    input.focus({ preventScroll: true });
  }

  /** 按住意见能拖开，免得挡住内容；没拖动就是点了一下，打开来改 */
  function grab(e, i, tag) {
    const [sx, sy, ax, ay] = [e.pageX, e.pageY, ...notes[i].at];
    let moved = false;
    tag.setPointerCapture(e.pointerId);
    tag.onpointermove = (m) => {
      const [dx, dy] = [m.pageX - sx, m.pageY - sy];
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) keep();
      moved = true;
      notes[i].at = [ax + dx, ay + dy];
      tag.style.translate = `${dx}px ${dy}px`;
    };
    tag.onpointerup = () => (moved ? changed() : edit(i));
  }

  /** 退回上一步：画错的一笔、写完的一条、删掉的、清空的，都能回来 */
  function undo() {
    if (!past.length) return;
    notes = JSON.parse(past.pop());
    if (past.length <= mark) close(); // 退到了正在写的这条开始之前
    changed();
    if (cur >= 0) ask();
  }

  /** 全部清掉 */
  function clear() {
    commit();
    if (!notes.length) return;
    keep();
    notes = [];
    changed();
    say('已清空，点“撤销”能找回来');
  }

  // 画一笔。还没写字之前接着画，都算同一条意见（比如圈一下再画个箭头）
  pad.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault();
    if (input.value.trim()) commit();
    if (cur < 0) {
      begin(notes.length);
      notes.push({ color, text: '', at: [0, 8], strokes: [] });
    } else keep();
    const p = [];
    /** 收一个点。离上一个太近的不要，画起来不卡，存的也少 */
    const add = (m) => {
      const [x, y] = [m.pageX, m.pageY].map((v) => Math.round(v * 10) / 10);
      if (!p.length || Math.hypot(x - p.at(-1)[0], y - p.at(-1)[1]) >= 2.5) p.push([x, y]);
    };
    add(e);
    pad.setPointerCapture(e.pointerId);
    let live = ink(p, notes[cur].color);
    layer.append(live);
    pad.onpointermove = (m) => { // 画的时候只换正在画的这一笔，别的不动，免得越画越慢
      const all = m.getCoalescedEvents?.() ?? [];
      for (const c of all.length ? all : [m]) add(c);
      const next = ink(p, notes[cur].color);
      live.replaceWith(next);
      live = next;
    };
    pad.onpointerup = pad.onpointercancel = () => {
      pad.onpointermove = pad.onpointerup = pad.onpointercancel = null;
      live.remove();
      notes[cur].strokes.push({ p, on: pin(p) });
      changed();
      ask();
    };
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { // 拼音选字时的回车不算
      e.preventDefault();
      commit();
    }
  };
  drop.onclick = () => {
    notes.splice(cur, 1);
    finish();
  };

  // ---------- 裁图 ----------

  /** 页面上的一块块内容，截图时不从中间切开。太高的表格按行算，并记住表头 */
  function blocks() {
    const KNOWN = 'figure,table,pre,ul,ol,p,h1,h2,h3,h4,h5,h6,blockquote,dl,details,svg,img';
    /** 一块从哪到哪 */
    const span = (e, head) => {
      const r = rectOf(e);
      return { a: r.y, b: r.y + r.h, head };
    };
    /** 一张图放不下的 */
    const tall = (e) => rectOf(e).h > MAX_PART;
    const known = [...document.querySelectorAll(KNOWN)].filter((e) => !e.closest('#pen-layer,[data-pen]') && e.checkVisibility());
    return [
      ...known.flatMap((e) => (!tall(e) ? [span(e)] : e.rows ? [...e.rows].map((row) => span(row, span(e.rows[0]))) : [])),
      // 没包在上面这些里的文字，算它所在的那个方块；包在太高的列表里的，按每一条算
      ...textBoxes().filter((e) => { const k = e.closest(KNOWN); return !k || (tall(k) && !k.rows); }).map((e) => span(e)),
    ].filter((r) => r.b > r.a);
  }

  /** 每处标注截哪一段：画到的块整块截，上下再多带一点；挨着的并成一段 */
  function parts(list) {
    const all = blocks();
    const out = list.flatMap((n, i) => spots(n).map((spot) => {
      const b = boundsOf(spot);
      const hit = all.filter((r) => r.a < b.y1 && r.b > b.y0);
      let a = Math.min(b.y0 - 120, ...hit.map((r) => r.a - 14));
      let z = Math.max(b.y1 + 120, ...hit.map((r) => r.b + 14));
      // 多带的那点如果切到没画到的块：矮的整块带上，高的整块不要
      // 挪一次可能又碰到别的块，所以多看几遍
      const rest = all.filter((r) => !hit.includes(r));
      for (let k = 0; k < 6; k++) {
        for (const r of rest) {
          if (r.a < a && r.b > a) a = r.b - r.a < 200 ? r.a - 6 : r.b;
          if (r.a < z && r.b > z) z = r.b - r.a < 200 ? r.b + 6 : r.a;
        }
      }
      const head = hit.find((r) => r.head)?.head;
      const first = boundsOf([n.strokes.find((s) => spot.includes(s))]);
      return { a: Math.max(0, a), b: Math.min(document.documentElement.scrollHeight, z), y: (first.y0 + first.y1) / 2, head: head && head.a < a ? head : null, ids: [i] };
    })).sort((p, q) => p.a - q.a);
    const merged = [];
    for (const r of out) {
      const last = merged.at(-1);
      if (last && r.a <= last.b + 40 && Math.max(last.b, r.b) - last.a <= MAX_PART) {
        last.b = Math.max(last.b, r.b);
        last.ids = [...new Set([...last.ids, ...r.ids])];
      } else merged.push(r);
    }
    // 一笔就画了很长的，切成几段，不出超长图；尽量切在两块之间
    return merged.flatMap((r) => {
      const cut = [];
      for (let a = r.a; a < r.b;) {
        let z = Math.min(r.b, a + MAX_PART);
        if (z < r.b) z = Math.min(z, ...all.filter((q) => q.a < z && q.b > z && q.a > a + 200).map((q) => q.a - 6));
        cut.push({ ...r, a, b: z, more: cut.length > 0, head: cut.length ? null : r.head });
        a = z;
      }
      return cut;
    });
  }

  /** 把整个页面（连同标注）变成一张图：页面自带样式、没有外部资源，浏览器自己就能画出来 */
  async function pageImage() {
    const root = document.documentElement.cloneNode(true);
    // 自己能滚动的块（比如窗口窄时的长表格）：图里停在同样的位置；不画滚动条，但给它留着原来占的地方，下面的内容才不会错位
    // 要在删东西之前做，两边的元素才对得上号
    const twins = root.querySelectorAll('*');
    for (const [i, e] of document.documentElement.querySelectorAll('*').entries()) {
      if (!e.clientWidth || e === document.body || (e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)) continue;
      const c = getComputedStyle(e);
      if (!/auto|scroll/.test(c.overflow)) continue;
      const [right, bottom] = [e.offsetWidth - e.clientWidth - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth), e.offsetHeight - e.clientHeight - parseFloat(c.borderTopWidth) - parseFloat(c.borderBottomWidth)];
      const t = twins[i];
      t.style.scrollbarWidth = 'none';
      if (right > 1) t.style.paddingRight = `${parseFloat(c.paddingRight) + right}px`;
      if (bottom > 1) t.style.paddingBottom = `${parseFloat(c.paddingBottom) + bottom}px`;
      if (!e.scrollLeft && !e.scrollTop) continue;
      for (const n of [...t.childNodes]) { // 复制出来的页面不能滚动，改成把里面的东西整体挪过去；光秃秃的文字先套一层才挪得动
        let k = n;
        if (n.nodeType === Node.TEXT_NODE) {
          k = el('pen-shift', '');
          n.replaceWith(k);
          k.append(n);
        }
        if (k.style) k.style.cssText += `;position:relative;left:${-e.scrollLeft}px;top:${-e.scrollTop}px`;
      }
    }
    for (const e of root.querySelectorAll('script,[data-pen="ui"]')) e.remove();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    for (const s of root.querySelectorAll('style')) {
      s.textContent = s.textContent
        // 深浅色按现在看到的样子定下来
        .replace(/\(prefers-color-scheme:\s*(dark|light)\)/g, (_, m) => ((m === 'dark') === dark ? '(min-width:0px)' : '(max-width:0px)'))
        // 外面会多套一层 svg，别让页面里写给 svg 的样式作用到它身上
        .replace(/(^|[\s,}>+~])svg(?=[\s.,{:>[])/g, '$1svg:where(:not([data-pen-root]))');
    }
    const w = document.documentElement.clientWidth;
    const h = document.documentElement.scrollHeight;
    const xml = new XMLSerializer().serializeToString(root);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="${NS}" data-pen-root="" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`)}`;
    await img.decode();
    return img;
  }

  /** 这一段属于哪一节：往上找最近的小标题 */
  const headingAt = (y) => [...document.querySelectorAll('h1,h2,h3')].filter((h) => rectOf(h).y < y).at(-1)?.textContent.trim() ?? '';

  /** 按宽度折行；画布不会自己换行 */
  function wrap(g, text, max) {
    const out = [''];
    for (const ch of text) {
      if (ch === '\n' || g.measureText(out.at(-1) + ch).width > max) out.push('');
      if (ch !== '\n') out[out.length - 1] += ch;
    }
    return out;
  }

  /** 把各段拼成图；太长就分几张。每段上面写文件和小标题，AI 才知道改哪个文件的哪里；下面列这一段的意见 */
  async function makeImages() {
    const img = await pageImage();
    const list = placed();
    const main = (document.querySelector('main') || document.body).getBoundingClientRect();
    // 宽度是正文那一栏；画到栏外去了就跟着放宽
    const drawn = boundsOf(list.flatMap((n) => n.strokes));
    const x = Math.max(0, Math.min(main.left + scrollX, drawn.x0 - 16));
    const w = Math.min(document.documentElement.clientWidth, Math.max(main.right + scrollX, drawn.x1 + 16)) - x;
    const [HEAD, LINE] = [30, 24];
    const ruler = document.createElement('canvas').getContext('2d');
    ruler.font = FONT;
    /** 意见那一条有多高 */
    const saidH = (r) => r.said.reduce((n, s) => n + s.lines.length * LINE, 16);
    /** 几段拼在一起有多高 */
    const heightOf = (rs) => rs.reduce((sum, r) => sum + HEAD + (r.head ? r.head.b - r.head.a : 0) + r.b - r.a + saidH(r), 0);
    const pages = [[]];
    for (const r of parts(list)) {
      r.said = r.ids.sort((p, q) => p - q).map((i) => ({ i, lines: wrap(ruler, notes[i].text || '（只有笔迹）', w - 62) }));
      if (pages.at(-1).length && heightOf([...pages.at(-1), r]) > MAX_EDGE) pages.push([]);
      pages.at(-1).push(r);
    }
    return pages.map((rs) => {
      const h = heightOf(rs);
      const k = Math.min(2, Math.max(1, MAX_EDGE / Math.max(w, h)));
      const c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      const g = c.getContext('2d');
      g.scale(k, k);
      g.fillStyle = getComputedStyle(document.body).backgroundColor;
      g.fillRect(0, 0, w, h);
      let y = 0;
      for (const r of rs) {
        const { a, b, head } = r;
        g.fillStyle = TEXT;
        g.fillRect(0, y, w, HEAD);
        g.fillStyle = '#fff';
        g.font = `13px ${SANS}`;
        g.fillText(`${WHERE}　${headingAt(r.y)}${r.more ? '（接上一段）' : ''}`, 12, y + 20, w - 24);
        y += HEAD;
        if (head) { // 长表格只截了几行，把表头带上
          g.drawImage(img, x, head.a, w, head.b - head.a, 0, y, w, head.b - head.a);
          y += head.b - head.a;
        }
        g.drawImage(img, x, a, w, b - a, 0, y, w, b - a);
        y += b - a;
        g.fillStyle = '#fff8dc'; // 意见放在一条浅黄色的底上，像便签，和页面内容分得开
        g.fillRect(0, y, w, saidH(r));
        y += 8;
        for (const { i, lines } of r.said) {
          g.fillStyle = notes[i].color;
          g.beginPath();
          g.arc(27, y + LINE / 2, 10.5, 0, 7);
          g.fill();
          if (rim(notes[i].color)) {
            g.strokeStyle = rim(notes[i].color);
            g.stroke();
          }
          g.fillStyle = onColor(notes[i].color);
          g.font = `600 13px ${SANS}`;
          g.textAlign = 'center';
          g.fillText(i + 1, 27, y + LINE / 2 + 4.5);
          g.textAlign = 'left';
          g.fillStyle = TEXT;
          g.font = FONT;
          for (const t of lines) {
            g.fillText(t, 46, y + LINE * 0.7);
            y += LINE;
          }
        }
        y += 8;
      }
      // 不用 toBlob：它要等浏览器空闲才开始，常常白等一秒
      return new Blob([Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), (q) => q.charCodeAt(0))], { type: 'image/png' });
    });
  }

  // ---------- 复制 ----------

  /** 剪贴板里只放一张图，粘贴到哪个 AI 都不会变成文字 */
  const put = (image) => navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);

  /** 生成图片，先复制第一张，再把几张都摆出来 */
  async function copy() {
    commit();
    if (!notes.length) return say('先画一笔再复制');
    copyBtn.textContent = '正在生成…';
    try {
      const making = makeImages();
      // 图要现画，先把"等会儿给图"的承诺交给剪贴板，免得浏览器认为已经不是用户点的那一下
      const wrote = put(making.then((l) => l[0])).then(() => '', (e) => `没复制成功：${e.message}`);
      const made = await making;
      const problem = await wrote;
      shots = made.map((blob, i) => ({ blob, url: URL.createObjectURL(blob), done: !i && !problem }));
      gallery(problem);
    } catch (e) {
      say(`没生成出来：${e.message}`);
    }
    copyBtn.textContent = '复制图片';
  }

  /** 复制完把图摆出来：鼠标放上去看大图，点哪张复制哪张 */
  function gallery(problem) {
    const n = shots.length;
    say(problem || (n < 2 ? '已复制，去粘贴给 AI' : shots.every((s) => s.done) ? `${n} 张都复制过了` : `一共 ${n} 张，打勾的已复制。粘贴后回来点下一张`), true);
    // 单独存放的图片、样式和 PDF，浏览器不让网页读，复制出来会缺；不能让人以为是完整的
    if (document.querySelector('embed,iframe,video,body img:not([src^="data:"]),link[rel~="stylesheet"]')) tip.append(el('div', 'display:block;margin-top:3px;color:#ffb454', '页面里有单独存放的图片、视频、样式或 PDF，图里会缺。放大看一眼，不行就用系统截图'));
    const row = el('div', 'display:flex;gap:8px;margin:9px 0 7px;overflow-x:auto');
    for (const [i, s] of shots.entries()) {
      const b = el('button', 'position:relative;flex:none;padding:0;border:0;border-radius:7px;background:#fff;cursor:pointer;overflow:hidden');
      const img = el('img', 'display:block;height:130px;max-width:260px;object-fit:cover;object-position:top');
      img.src = s.url;
      b.append(img, el('span', `position:absolute;left:5px;top:5px;min-width:22px;height:22px;border-radius:11px;text-align:center;background:${s.done ? '#12a150' : '#fff'};color:${s.done ? '#fff' : TEXT};box-shadow:0 0 0 1px #0003;font:600 13px/22px ${SANS}`, s.done ? '✓' : i + 1));
      b.title = '点一下复制这张';
      b.onclick = () => put(s.blob).then(() => { s.done = true; gallery(); }, (e) => gallery(`没复制成功：${e.message}`));
      b.onpointerenter = () => { big.src = s.url; big.style.display = 'block'; };
      b.onpointerleave = () => { big.style.display = 'none'; };
      row.append(b);
    }
    const foot = el('div', 'display:flex;gap:4px;margin-left:-8px');
    button(foot, '存成文件', saveAll, '几张图一次存进下载文件夹，让 AI 自己去读');
    button(foot, '关掉', hush);
    tip.append(row, foot);
  }

  /** 几张图一次存进下载文件夹，再往剪贴板放一句话，让 AI 自己去读 */
  async function saveAll() {
    const time = new Date().toLocaleString('sv').replace(/\D/g, '').slice(4); // 名字带上时间，不会和以前存的重名
    const names = shots.map((_, i) => `${(PATH.at(-1) || 'page').replace(/\.\w+$/, '')}-批注-${time}-${i + 1}.png`);
    for (const [i, s] of shots.entries()) {
      const a = el('a', '');
      a.href = s.url;
      a.download = names[i];
      a.click();
    }
    try {
      await navigator.clipboard.writeText(`请看我对 ${WHERE} 画的批注，图在下载文件夹里：${names.join('、')}`);
      say('已存进下载文件夹。剪贴板里换成了一句话，粘贴给 AI，它会自己去读');
    } catch {
      say(`已存进下载文件夹：${names.join('、')}`);
    }
  }

  // ---------- 工具条 ----------

  /** 工具条上方闪一句提示；stay 时一直留着 */
  function say(text, stay) {
    clearTimeout(timer);
    palette.style.display = 'none';
    tip.textContent = text;
    tip.style.display = 'block';
    if (!stay) timer = setTimeout(hush, Math.max(2600, text.length * 130)); // 字多就多留一会儿
  }

  /** 收起提示和大图 */
  function hush() {
    clearTimeout(timer);
    tip.style.display = big.style.display = 'none';
  }

  /** 加一个按钮 */
  function button(to, text, act, title = '') {
    const b = el('button', 'padding:7px 12px;border:0;border-radius:8px;background:transparent;color:#fff;font:inherit;cursor:pointer', text);
    b.title = title;
    b.onclick = act;
    to.append(b);
    return b;
  }

  /** 换颜色：以后画的都用它，正在写的那条也跟着换 */
  function pick(c) {
    color = c;
    store('pen-color', c);
    if (cur >= 0) {
      notes[cur].color = c;
      changed();
      ask();
    }
    paint();
  }

  /** 工具条上的颜色换成现在用的 */
  function paint() {
    const on = pad.style.display === 'block';
    penBtn.textContent = on ? '画完了' : '画笔';
    penBtn.style.background = on ? color : 'transparent';
    penBtn.style.color = on ? onColor(color) : '#fff';
    penBtn.style.boxShadow = on && bright(color) < 50 ? THIN : 'none';
    dot.firstChild.style.background = color;
    any.value = color;
    const own = !Object.values(COLORS).includes(color); // 用的是自己选的颜色
    for (const b of palette.children) b.style.outline = (b === more ? own : b.dataset.c === color) ? '2px solid #fff' : 'none';
  }

  /** 开始画、停下来：停下来时页面恢复正常，能选字、点链接 */
  function toggle(on = pad.style.display !== 'block') {
    if (!on) commit();
    pad.style.display = on ? 'block' : 'none';
    paint();
  }

  const penBtn = button(bar, '', () => toggle());
  const dot = button(bar, '', () => { hush(); palette.style.display = palette.style.display === 'flex' ? 'none' : 'flex'; }, '换颜色');
  dot.append(el('span', 'display:block;width:18px;height:18px;border-radius:50%;box-shadow:0 0 0 2px #fff'));
  button(bar, '撤销', undo, 'Ctrl+Z');
  button(bar, '清空', clear);
  const copyBtn = button(bar, '复制图片', copy);

  const ROUND = 'position:relative;box-sizing:border-box;width:24px;height:24px;padding:0;border:0;border-radius:50%;outline-offset:2px;cursor:pointer';
  for (const [name, c] of Object.entries(COLORS)) {
    const b = el('button', `${ROUND};background:${c}${bright(c) < 50 ? `;box-shadow:${THIN}` : ''}`);
    b.dataset.c = c;
    b.title = name;
    b.onclick = () => { pick(c); palette.style.display = 'none'; };
    palette.append(b);
  }
  const more = el('label', `${ROUND};background:conic-gradient(red,#ff0,#0f0,#0ff,#00f,#f0f,red)`);
  more.title = '自己选一个颜色';
  const any = el('input', 'position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer');
  any.type = 'color';
  any.value = color;
  any.oninput = () => pick(any.value);
  more.append(any);
  palette.append(more);

  document.documentElement.append(layer, pad, dock, big);
  // 窗口变宽变窄、折叠块打开收起，都会让内容挪位置，标注跟着重画
  const watch = new ResizeObserver(() => { render(); if (cur >= 0 && notes[cur].strokes.length) ask(); });
  watch.observe(document.documentElement);
  watch.observe(document.body);
  addEventListener('scroll', (e) => { if (e.target !== document) render(); }, true); // 表格自己横着滚动时也一样
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      toggle(false);
      hush();
    }
    // 输入框里有字的时候，Ctrl+Z 留给打字用
    const typing = e.target.value && e.target !== any;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      undo();
    }
  });
  paint();
  render();
  window.__pen = () => toggle();
  toggle(true); // 点一下收藏，直接就能画
})();
