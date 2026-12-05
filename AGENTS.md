# AGENTS.md — fruit-ninja

## 硬约束

- 非官方、非商业的《水果忍者》复刻；**不使用原作素材**。水果、炸弹、香蕉、道场、UI 图、刀光、粒子和音效全部在运行时由代码生成；不引入外部图片、音频、字体或前端框架。
- 运行时 UI 和文案保持全中文；标题可使用英文装饰字。视觉方向是深色夜间道场 + 低多边形水果，不改成卡通风或 3D 写实风。
- 所有资源使用相对路径；页面必须能作为 iframe 运行。返回总站只通过 `postMessage({ type: 'lowpoly:exit' })`，开局可用时发 `lowpoly:ready`。
- 浏览器只加载 `index.html`、`styles.css`、`game.js` 三个运行时文件；`site/` 由 `npm run stage` 生成，不提交。
- 改 `src/` 后必须 bump `index.html` 里 `game.js?v=NN`；改 `styles.css` 后 bump `styles.css?v=NN`。

## 运行与构建

```powershell
npm install
npm run typecheck
npm run build      # esbuild src/main.ts -> dist/game.js
npm run stage      # index.html + styles.css + game.js -> site/
npm run check      # typecheck + build + stage
python -m http.server 8765 --directory site --bind 127.0.0.1
```

- esbuild 0.28.2，TypeScript 5.x；esbuild 不做类型检查，`npm run typecheck` 必须单独通过。
- `cover.svg` 是总站封面，不进 `site/`；`lowpoly.json` 使用它。
- 本地测试必须通过 HTTP 打开，不要用 `file://`。

## 架构

- `src/main.ts`：DOM 外壳。标题页、模式卡、HUD、暂停/结算、按钮、键盘、指针、存储、`lowpoly:ready/exit`。`Game` 不直接碰 DOM。
- `src/game.ts`：单局状态机（`menu/ready/playing/paused/ending/over`）、生成、物理、刀锋命中、计分、渲染。调试入口 `window.__fruitNinja` 也在这里接线。
- 果块外观在 `makePiece` 时由 `bakePieceArt` 一次性烘焙到离屏 canvas；`drawPiece` 每帧只做一次 `drawImage`。不要改回逐帧 `clip()` / `drawCutFaceBand()`：多段切时那会明显掉帧。
- `src/fruits.ts`：用 Canvas 程序化生成水果精灵（400×400，9 种水果 + 炸弹 + 3 种特殊香蕉）。**不要手改生成结果**，改配色/轮廓/切面逻辑后重新加载即可，没有预生成文件。
- `src/background.ts`：夜间道场，`resize()` 时烘焙到离屏画布；动态层只画灯笼呼吸、尘埃、落叶和薄雾。
- `src/effects.ts`：粒子、果汁污渍、冲击波、飘字、震屏、闪光。粒子上限 420、污渍上限 26，不要无限增长。
- `src/blade.ts`：轨迹点 + 渐隐；`move()` 返回给 `Game` 做线段命中，命中阈值 `speed >= 85`。
- `src/audio.ts`：首次用户手势后创建 `AudioContext`；主增益 → 压缩器 → destination。不要改成加载外部音频。
- `src/util.ts`：数学、颜色、存储。`src/types.ts`：共享类型。

## 机制约定

- 模式：经典 3 条命、不限时；街机 60 秒；禅意 90 秒且不生成炸弹。
- 基础分 10；会心 8.5% 概率 ×2；双倍香蕉期间再 ×2。炸弹：经典立即结束；街机/禅意扣 20 分。
- **只有整果第一次切开计分**；果块继续切只给果汁/音效，不增加分数、`stats.cut` 或连斩数，防止反复切同一块刷分。
- 同一刀内，每次切开时记录切前范围（整果半径 `r` / 果块 `boundR`）；新果块在刀尖仍位于该范围内时免疫。刀尖离开范围后守卫解除，同一刀不用抬手也能继续切；不要改成整刀 `strokeId` 锁死。
- 守卫必须在**每个 `pointermove`** 更新，包括太慢、没触发切片的那次移动；否则刀尖离开范围后仍会被旧守卫挡住。守卫只保护这次切出来的新果块，不影响其他水果和旧果块。
- 连斩按**同一次按下-抬起**统计，3 个及以上在抬手时加分：`个数 × 10 × 双倍倍率`；切到炸弹会清空本次连斩。
- 特殊香蕉：冰冻 5.5 秒（水果物理 ×0.34，计时器照常走）、双倍 8 秒、狂热 4.5 秒（生成间隔 0.15 秒）。
- 水果从屏幕下方抛物线抛起，落出屏幕算漏掉；经典模式漏水果扣命，街机/禅意只记统计。
- 排行榜按模式保留前 5：`fruit-ninja:scores:v2`（`{score, at}` 数组），生涯统计 `fruit-ninja:career:v1`，静音键 `fruit-ninja:muted:v1`，模式记忆 `fruit-ninja:mode:v1`。旧 `fruit-ninja:bests:v1` 只读迁移，不再写入。
- 结算时更新前 5 与生涯统计；`GameResult.rank` 是本局名次（0 = 未上榜），UI 用它显示「第 N 名」。`newBest` 只在 rank === 1 且分数 > 0 时成立。
- 尊重 `prefers-reduced-motion`：main 调 `Game.setReducedMotion`，进而让背景停止尘埃/落叶、Effects 减少粒子。不要在 Game 里直接读 `matchMedia`。
- 切果声按 `FRUIT_PITCH` 变调，`AudioEngine.playSlice` 在 140ms 内最多放行 5 个并发声；果块二次切用更高音高、更低强度。
- 切片视觉：整果按**实际刀线**（可偏心）用半平面裁切精灵；果块保留累积切面，可以继续切。每颗水果最多 4 刀 / 16 块，单块面积低于整果轮廓的 1.2% 就停止；活动果块上限 56。不要改回“固定中心切两半”。
- 果块用 `PieceEntity`：`poly` 是 sprite 局部归一化轮廓，`centroid` 决定物理/碰撞中心，`cuts` 是累积的半平面切面。切面同时用于绘制和下一次裁切，改签名必须同步 `drawPiece` 与 `splitSource`。
- 果块物理按重心算；切开瞬间新块的世界位置 = 原精灵中心 + R(rot)·(新重心偏移)，速度要补 `ω × 杠杆`，否则会瞬移。
- 切割冲量分两部分：切面**法线**方向让两块分开，刀锋**切线**方向给两块相同的顺挥刀推力（`LocalCut.tx/ty`），力度随刀速和水果尺寸缩放；不要只给法线力，否则果块不会顺着刀飞。

## 验证方式

没有自动化测试；改完必须做浏览器 smoke test：

1. `npm run check` 通过，`site/` 三个文件存在。
2. 标题页 → 三种模式 → 开始 → 倒计时 → 切水果 → 暂停 → 继续 → 结算 → 再开一局 → 返回标题。
3. 鼠标按住拖动可连续切多个水果；3 个以上有连斩横幅和额外分；松开后刀光渐隐。
4. 经典漏 3 个水果结算；切炸弹立即结算；街机切炸弹扣分但不结束；计时到 0 结算。
5. 三种特殊香蕉都能触发对应 HUD 徽章、色调和音效。
6. iframe 内显示「返回游戏厅」，点击后父页面收到 `lowpoly:exit`；窄屏 390×700 和横屏 844×390 不溢出。
7. 控制台无报错；刷新、全屏、浏览器后退正常。

调试 API：

```js
__fruitNinja.start('classic')
__fruitNinja.state()
__fruitNinja.spawn('fruit', 'watermelon', 300, 300)
__fruitNinja.spawn('banana', '', 300, 300, 'freeze')
__fruitNinja.slice(200, 300, 400, 300)
__fruitNinja.loseLife()
__fruitNinja.expire()
__fruitNinja.finish()
```

## 版权

《水果忍者》原作版权归 Halfbrick Studios。本仓库是非官方、非商业同人学习项目；所有运行时素材由代码生成；不提交原作图片、音频、反编译产物或参考图。
