// 检查一份 HTML 图解，再截好深色、浅色的图。
// 查这些：图里的字有没有压住、出框、太小，线有没有穿过字，图以外的字多不多，半屏放不放得下，有没有引用外部文件，和 md 对不对得上。
// 用法：node check.mjs 图解.html [依据.md]    不写 md 就找同名的
// 不用装东西，只要 Node 和本机的 Chrome、Edge 或 Chromium；浏览器不在常见位置时，用环境变量 CHROME 指给它。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [file, mdArg] = process.argv.slice(2);
if (!file) {
  console.log('用法：node check.mjs 图解.html [依据.md]');
  process.exit(2);
}
const html = fs.readFileSync(file, 'utf8');
const md = mdArg ?? file.replace(/\.html?$/i, '.md');
const must = []; // 一定要改的
const maybe = []; // 看一眼，可能没事的
const shots = []; // 截好的图

/** 找本机的浏览器 */
function browser() {
  const list = [
    process.env.CHROME,
    ...['C:/Program Files', 'C:/Program Files (x86)', process.env.LOCALAPPDATA].flatMap((d) => [`${d}/Google/Chrome/Application/chrome.exe`, `${d}/Microsoft/Edge/Application/msedge.exe`]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ...['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'].map((n) => `/usr/bin/${n}`),
    '/snap/bin/chromium',
  ];
  return list.find((p) => p && fs.existsSync(p));
}

/** 开一个无头浏览器，用管道给它发命令：不占端口，也不用装东西 */
function launch(exe) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'draw-doc-'));
  const root = process.getuid?.() === 0 ? ['--no-sandbox'] : []; // 容器里常用 root，不加这个浏览器不肯启动
  const p = spawn(exe, ['--headless=new', '--remote-debugging-pipe', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, ...root], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const waiting = new Map();
  let id = 0;
  let rest = '';
  let gone = null;
  const quit = new Promise((ok) => {
    const end = (e) => {
      gone = e instanceof Error ? e : new Error('浏览器自己退出了');
      for (const w of waiting.values()) w.no(gone);
      ok();
    };
    p.once('exit', end).once('error', end);
  });
  p.stdio[3].on('error', () => {}); // 浏览器退出后管道会报错，上面已经处理了
  p.stdio[4].setEncoding('utf8').on('data', (d) => {
    const parts = (rest + d).split('\0');
    rest = parts.pop();
    for (const m of parts.map((t) => JSON.parse(t))) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (w) m.error ? w.no(new Error(m.error.message)) : w.ok(m.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    if (gone) return no(gone);
    waiting.set(++id, { ok, no });
    p.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  const close = async () => {
    send('Browser.close').catch(() => {});
    const slow = setTimeout(() => p.kill(), 3000);
    await quit;
    clearTimeout(slow);
    fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {}); // 删不掉就算了，在系统临时文件夹里
  };
  return { send, close };
}

/** 在页面里运行：量每张图，返回问题。图里的坐标用 SVG 自己的单位，和窗口多宽无关 */
function measure() {
  const out = [];
  /** 往里缩一点，刚好挨着的不算压住 */
  const shrink = (b, d) => ({ x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d });
  const cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const inside = (a, b, t) => a.x >= b.x - t && a.y >= b.y - t && a.x + a.w <= b.x + b.w + t && a.y + a.h <= b.y + b.h + t;
  const holds = (b, p) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;
  /** 一个图形的外框，换算到整张图的坐标里（外面套了平移、缩放也对） */
  const box = (e, svg) => {
    const b = e.getBBox();
    const m = svg.getScreenCTM().inverse().multiply(e.getScreenCTM());
    const [p, q] = [new DOMPoint(b.x, b.y), new DOMPoint(b.x + b.width, b.y + b.height)].map((v) => v.matrixTransform(m));
    return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) };
  };
  const heads = [...document.querySelectorAll('h1,h2,h3,h4')];
  const seen = new Map();
  for (const svg of document.querySelectorAll('svg[viewBox]')) {
    const head = heads.filter((h) => h.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.textContent.trim() ?? '开头';
    seen.set(head, (seen.get(head) || 0) + 1);
    const where = `「${head}」${seen.get(head) > 1 ? `第 ${seen.get(head)} 张` : ''}`;
    const say = (t) => out.push(`${where}：${t}`);
    const vb = svg.viewBox.baseVal;
    const order = new Map([...svg.querySelectorAll('*')].map((e, i) => [e, i]));
    const own = (sel) => [...svg.querySelectorAll(sel)].filter((e) => !e.closest('defs,marker,symbol') && e.checkVisibility());
    /** 字自己描了一圈底色的边，压在线上也看得清 */
    const halo = (e) => getComputedStyle(e).paintOrder.startsWith('stroke') && getComputedStyle(e).stroke !== 'none';
    const texts = own('text').filter((t) => t.textContent.trim()).map((e) => ({ e, s: e.textContent.trim().slice(0, 20), b: box(e, svg), halo: halo(e) }));
    // solid：有底色，会挡住先画的东西；edge：有描边，字压上去才难看
    const rects = own('rect').map((e) => { const c = getComputedStyle(e); return { e, b: box(e, svg), solid: c.fill !== 'none', edge: c.stroke !== 'none' }; }).filter((r) => r.b.w > 14 && r.b.h > 14);
    const tiny = Math.min(...texts.map((t) => parseFloat(getComputedStyle(t.e).fontSize) * svg.getScreenCTM().a));
    if (tiny < 11) say(`最小的字只有 ${tiny.toFixed(1)} 像素，看不清。图太宽了，拆成几张，或者竖着排`);
    for (const [i, t] of texts.entries()) {
      if (!inside(t.b, { x: vb.x, y: vb.y, w: vb.width, h: vb.height }, 1)) say(`字超出图外「${t.s}」`);
      for (const u of texts.slice(i + 1)) if (cross(shrink(t.b, 1.5), shrink(u.b, 1.5))) say(`字压住字「${t.s}」和「${u.s}」`);
      const mid = { x: t.b.x + t.b.w / 2, y: t.b.y + t.b.h / 2 };
      const host = rects.filter((r) => holds(r.b, mid)).sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)[0];
      if (host?.edge && !t.halo && !inside(t.b, host.b, 0.5)) say(`字出框「${t.s}」`);
      const under = (r) => host?.solid && order.get(host.e) > order.get(r.e) && inside(t.b, host.b, 0.5); // 字有自己的底，下面的框线看不见
      for (const r of rects) if (r !== host && r.edge && !t.halo && !under(r) && cross(shrink(t.b, 1.5), r.b) && !inside(t.b, r.b, 1.5) && !inside(r.b, t.b, 0)) say(`字压在框边上「${t.s}」`);
    }
    for (const line of own('line,polyline,path')) {
      const style = getComputedStyle(line);
      if (style.stroke === 'none' || (style.fill !== 'none' && line.localName === 'path')) continue; // 实心的图形不是连线
      const m = svg.getScreenCTM().inverse().multiply(line.getScreenCTM());
      const long = line.getTotalLength();
      const pts = Array.from({ length: Math.floor(long / 2) + 1 }, (_, i) => line.getPointAtLength(i * 2).matrixTransform(m));
      const at = order.get(line);
      const hidden = (p) => rects.some((r) => r.solid && order.get(r.e) > at && holds(shrink(r.b, 1.5), p));
      for (const t of texts) if (!(t.halo && order.get(t.e) > at) && pts.some((p) => holds(shrink(t.b, 1.5), p) && !hidden(p))) say(`线穿过字「${t.s}」`);
      // 中间从框下面穿过去是正常的（时序图的竖线就这样），头尾被盖住才是画错了
      if (hidden(pts[0]) || hidden(pts.at(-1))) say('有一根线的头或尾被后画的框盖住了，把线放到最后画');
    }
  }
  const root = document.documentElement;
  const rest = document.body.cloneNode(true);
  for (const e of rest.querySelectorAll('svg,table,style,script')) e.remove();
  const figures = [...document.querySelectorAll('svg[viewBox]')].filter((e) => e.querySelectorAll('text').length > 2).length;
  return { out: [...new Set(out)], figures, words: rest.textContent.replace(/\s/g, '').length, wide: Math.max(root.scrollWidth, document.body.scrollWidth) - root.clientWidth, height: root.scrollHeight, tops: [...document.querySelectorAll('h2,h3')].map((h) => h.getBoundingClientRect().y + scrollY - 24), text: document.body.innerText };
}

/** 长页面分成几张截，尽量在小标题上面断开。一张太高，AI 看的时候会缩小，字就糊了 */
function split(tops, height, max = 1600) {
  const cuts = [0];
  while (height - cuts.at(-1) > max) {
    const from = cuts.at(-1);
    cuts.push(tops.filter((t) => t > from + max / 3 && t <= from + max).at(-1) ?? from + max);
  }
  return cuts.map((y, i) => [y, (cuts[i + 1] ?? height) - y]);
}

/** 打开原文件，量一遍，再截图。返回页面上的文字 */
async function look(exe) {
  const b = launch(exe);
  try {
    const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => b.send(method, params, sessionId);
    const run = async (code) => {
      const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const size = (width) => send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await size(1280);
    await send('Page.navigate', { url: pathToFileURL(path.resolve(file)).href });
    const latest = Date.now() + 8000; // 引用了连不上的外部文件时，不一直等
    while (Date.now() < latest && ((await run('location.href')) === 'about:blank' || (await run('document.readyState')) !== 'complete')) await new Promise((ok) => setTimeout(ok, 30));
    await run('Promise.race([document.fonts.ready, new Promise((ok) => setTimeout(ok, 2000))]).then(() => 0)');
    const full = await run(`(${measure})()`);
    must.push(...full.out);
    const each = Math.round(full.words / full.figures);
    if (!full.figures) maybe.push('一张图都没有');
    else if (each > 250) maybe.push(`图 ${full.figures} 张，图和表以外的字 ${full.words} 个，平均一张图配 ${each} 个。能画进图里的画进去，别的再删`);

    const dir = path.join(os.tmpdir(), 'draw-doc');
    const name = path.basename(file).replace(/\.html?$/i, '');
    fs.mkdirSync(dir, { recursive: true });
    // 这里不用 rmSync：Node 24 在 Windows 上用它删中文名的文件，整个进程会崩掉
    for (const old of fs.readdirSync(dir)) if (old.startsWith(`${name}-深色-`) || old.startsWith(`${name}-浅色-`)) fs.unlinkSync(path.join(dir, old));
    for (const [title, value] of [['深色', 'dark'], ['浅色', 'light']]) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
      for (const [i, [y, height]] of split(full.tops, full.height).entries()) {
        const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y, width: 1280, height, scale: 1 } });
        shots.push(path.join(dir, `${name}-${title}-${i + 1}.png`));
        fs.writeFileSync(shots.at(-1), Buffer.from(data, 'base64'));
      }
    }

    await size(960);
    const half = await run(`(${measure})()`);
    if (half.wide > 1) must.push(`窗口缩到半屏（960 宽）时，页面横着多出 ${half.wide} 像素。宽的表格、代码外面套一层能横着滚动的`);
    return full.text;
  } finally {
    await b.close();
  }
}

// ---------- 不用浏览器的 ----------
const body = html.replace(/<!--[\s\S]*?-->/g, '');
const outside = [...body.matchAll(/<(?:img|script|iframe|video|audio|source|embed)\b[^>]*?\bsrc=["'](?!data:|#)([^"']+)|<link\b[^>]*?rel=["']?stylesheet[^>]*?href=["']([^"']+)|url\(["']?(?!data:|#)([^"')]+)|@import\s+["']([^"']+)/gi)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
if (outside.length) must.push(`引用了外部文件，要写进 HTML 里：${[...new Set(outside)].slice(0, 5).join('、')}`);
if (!/<h2\b/i.test(body)) must.push('没有 h2 小标题，批注图上看不出是哪一节');
const fixed = [...body.replace(/<style[\s\S]*?<\/style>/gi, '').matchAll(/\b(?:fill|stroke|color|background(?:-color)?)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8}\b|white\b|black\b)/gi)].map((m) => m[1]);
if (fixed.length) maybe.push(`有 ${fixed.length} 处颜色写死在标签上（${[...new Set(fixed)].slice(0, 5).join('、')}），深色、浅色下都看一眼`);
if (!/prefers-color-scheme|light-dark\(/.test(html)) maybe.push('没有深色样式');

// ---------- 用浏览器量、截图 ----------
let text = '';
const exe = browser();
if (!exe) maybe.push('没找到浏览器，图没有量，也没有截图。用环境变量 CHROME 指出浏览器在哪');
else {
  try {
    text = await look(exe);
  } catch (e) {
    must.push(`浏览器没跑完，图没有检查全：${e.message.split('\n')[0]}`);
  }
}

// ---------- 和 md 对 ----------
if (!fs.existsSync(md)) maybe.push(`没找到依据的 md（${path.basename(md)}），没有核对内容`);
else {
  const source = fs.readFileSync(md, 'utf8');
  const plain = (s) => s.replace(/[\s,，]/g, '').toLowerCase();
  const all = plain(source);
  // 代码名、文件名、带单位的数字：写错了最难发现，也最好查
  const code = [...body.matchAll(/<code>([^<]{2,60})<\/code>/g)].map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  const nums = [...text.matchAll(/\d[\d,.]*\s*(?:%|毫秒|秒|分钟|小时|天|周|个月|年|KB|MB|GB|TB|ms|元|万|倍|条|次|个|步|页|张|字|行|本|份|件|台|人|格|句|轮)/g)].map((m) => m[0]);
  const small = (t) => /^\d+\s*[条次个步页张字行本份件台人格句轮]$/.test(t) && parseInt(t) <= 10; // "3 步""2 次"这类小数目不用核对
  const lost = [...new Set([...code, ...nums])].filter((t) => !all.includes(plain(t)) && !small(t) && !t.includes(path.basename(md)));
  if (lost.length) maybe.push(`md 里没有这些，核对一下（${lost.length} 个）：${lost.slice(0, 15).join('、')}${lost.length > 15 ? '……' : ''}`);
  const ask = /class=["'][^"']*\bask\b/.test(body);
  if (ask && !source.includes('待定')) maybe.push('HTML 上有“要你定的事”，md 里没有标“待定”。另一个 AI 拿着 md 会以为都定了');
  if (!ask && source.includes('待定')) maybe.push('md 里还有“待定”，HTML 开头没有“要你定的事”');
}

if (!must.length && !maybe.length) console.log('没有发现问题');
for (const [title, list] of [['要改', must], ['看一眼', maybe], ['截图，打开看一遍', shots]]) if (list.length) console.log(`${title}：\n${list.map((t) => `- ${t}`).join('\n')}`);
process.exitCode = must.length ? 1 : 0;
