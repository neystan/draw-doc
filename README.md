# draw-doc

一个给 coding agent 用的 skill：同一件事写两份文档。md 写全，给 AI 当依据；HTML 用图讲清整个架构和流程，给人看。看完想改哪里，直接在图上圈画、写意见，复制成一张图贴回给 AI。

> An agent skill that writes every plan twice: a complete Markdown file for the AI to work from, and a diagram-first HTML page for you to read. Circle anything on the page, add a note, and paste the marked-up image back to the agent. The instructions are in Chinese.

![图解的样子：一张整个系统的架构图，一张还书的流程图](images/diagram.png)

## 为什么要它

让 AI 写方案，写细了人看不下去，写短了 AI 又没法照着做。分成两份，各看各的：

| | 给谁看 | 写什么 |
|---|---|---|
| `方案.md` | AI | 目标、怎么做、分几步、怎么验证，写全 |
| `方案.html` | 你 | 架构和流程画成图，字很少，开头列出要你定的事 |

两份对不上时以 md 为准，要改就一起改。

## 安装

把文件夹放到 agent 会读的位置就行。

Claude Code：

```bash
git clone https://github.com/neystan/draw-doc.git ~/.claude/skills/draw-doc
```

Codex 和其他会读 `~/.agents/skills` 的 agent：

```bash
git clone https://github.com/neystan/draw-doc.git ~/.agents/skills/draw-doc
```

更新时在那个文件夹里运行 `git pull`，卸载就删掉文件夹。

检查图解的脚本要用到 Node 和本机的 Chrome、Edge 或 Chromium，不用另外装依赖。没有它们也能写文档，只是少了自动检查。

## 使用

| 想做什么 | Claude Code | Codex |
|---|---|---|
| 新写一件事 | `/draw-doc 给网站加上登录` | `$draw-doc 给网站加上登录` |
| 已经有 md，只补图解 | `/draw-doc docs/登录.md` | `$draw-doc docs/登录.md` |

你说"写个某某的方案"时，agent 觉得合适也会自己用它。

## 在图上提意见

1. 用浏览器打开 `assets/安装画笔.html`，把"画笔"拖到收藏栏。只要做一次。
2. 打开图解，点收藏栏里的画笔，圈出来，写一句意见。
3. 点"复制图片"，粘贴给 AI。要用能看图的模型。

AI 收到的图是这样的，只截出你画过的地方，意见列在下面：

![批注图的样子：圈画旁边有编号，每个编号的意见列在画面下面](images/markup.png)

它会先复述每一条打算怎么改，都清楚就直接改；有一条看不准，会先问你。

画笔只在你自己的浏览器里运行，不联网，不上传任何东西，源码在 [pen/pen.js](pen/pen.js)。它在别的网页上也能用，但网页引用的外部图片可能截不进去，它会提醒你。

## 目前的情况

| 部分 | 情况 |
|---|---|
| Claude Code | 在 Windows 上能认出这个 skill |
| Codex | 位置按通用标准放，还没有确认过 |
| 检查脚本 | 在 Windows 的 Chrome 和 Edge 上试过，Mac 和 Linux 没试过 |
| 画笔 | 在 Windows 的 Chrome 和 Edge 上试过 |

上面图里的"夜间还书柜"是虚构的例子。发现问题欢迎提 issue。

## 文件

- `SKILL.md`：给 agent 的说明，怎么写、收到批注图怎么改。
- `assets/template.html`：图解模板，带深浅两套颜色和三种画好的图。
- `assets/安装画笔.html`：画笔的安装页，由 `pen/` 生成。
- `scripts/check.mjs`：检查图解有没有字叠住、线穿过字、和 md 对不上，再截图给 agent 看。只检查，不改文件。
- `pen/`：画笔的源码和生成安装页的脚本。用这个 skill 不需要它，想看画笔做了什么、想自己改时再看。

## 许可证

[MIT](LICENSE)
