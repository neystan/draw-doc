// 把 pen.js 压缩成一个收藏栏按钮，生成 ../assets/安装画笔.html。改了 pen.js 或示例图以后跑：
//   npm install      只要第一次
//   node build.mjs
import fs from 'node:fs';
import { rolldown } from 'rolldown';

const here = import.meta.dirname;
const page = `${here}/../assets/安装画笔.html`;

/** 压缩代码，变成能放进收藏的 javascript: 链接 */
async function bookmark() {
  const bundle = await rolldown({ input: `${here}/pen.js`, logLevel: 'silent' });
  const { output } = await bundle.generate({ format: 'iife', minify: true });
  await bundle.close();
  return `javascript:${encodeURIComponent(output[0].code.trim())}`;
}

/** 示例图直接写进页面里：安装页只有一个文件，也能被画笔截到 */
const picture = (name) => `data:image/webp;base64,${fs.readFileSync(`${here}/示例/${name}.webp`).toString('base64')}`;

const url = (await bookmark()).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const alt = '一页“还书流程”，上面有三条批注：划掉半句话、把一个方框移到箭头指的位置、正在给另一个方框写意见';

fs.writeFileSync(page, `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>画笔</title>
<style>
:root { --bg: #fff; --fg: #1b1b1b; --dim: #666; --line: #c2c2c2; }
img { display: block; width: 100%; box-sizing: border-box; margin: 26px 0; border: 1px solid var(--line); }
.dark { display: none; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #1c1c1c; --fg: #f0f0f0; --dim: #a3a3a3; --line: #555; }
  .dark { display: block; }
  .light { display: none; }
}
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.7 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif; }
main { max-width: 880px; margin: 0 auto; padding: 52px 24px 64px; }
h1 { margin: 0; font-size: 30px; line-height: 1.6; }
h1 a { padding: 3px 14px 5px; border: 1px solid var(--fg); border-radius: 4px; color: inherit; text-decoration: none; cursor: grab; }
p { margin: 8px 0 0; color: var(--dim); }
dl { display: grid; grid-template-columns: 5em 1fr; gap: 5px 12px; margin: 0; }
dt { font-weight: 600; }
dd { margin: 0; }
</style>
</head>
<body>
<main>
<h1>把 <a href="${url}">画笔</a> 拖到收藏栏</h1>
<p>收藏栏没显示，就按 Ctrl+Shift+B。装过旧版的，先把旧的删掉。单击“画笔”，可以先在这一页试用。</p>
<img class="light" src="${picture('浅色')}" alt="${alt}">
<img class="dark" src="${picture('深色')}" alt="${alt}">
<dl>
<dt>画</dt><dd>圈、叉、箭头都行。写字之前画的几笔算同一条意见，只点一下会留下编号。</dd>
<dt>修改</dt><dd>单击意见可以改字或删除，拖动可以移开。</dd>
<dt>颜色</dt><dd>点工具栏里的圆点。</dd>
<dt>撤销</dt><dd>Ctrl+Z。删除和清空也能撤销。</dd>
<dt>交给 AI</dt><dd>点“复制图片”，然后粘贴。分成几张时，单击缩略图切换；“存成文件”会一次存下全部。</dd>
<dt>停止</dt><dd>点“画完了”，或按 Esc。</dd>
<dt>保存</dt><dd>标注留在这台电脑的浏览器里，刷新后再点“画笔”就会回来。页面改过，或 30 天没动，会自动清除。</dd>
</dl>
</main>
</body>
</html>
`);
console.log('安装画笔.html', fs.statSync(page).size, '字节');
