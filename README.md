# 水果忍者 · FRUIT NINJA LOWPOLY

一个非官方、非商业的《水果忍者》同人复刻版：原生 Canvas 2D、低多边形画面、全程序化美术与 WebAudio 音效。

- 总站入口：<https://fzcpp.github.io/lowpoly-game/>（`games/fruit-ninja/`）
- 游戏仓库：<https://github.com/Fzcpp/fruit-ninja>

## 玩法

按住鼠标左键或手指，划过飞起的水果，把它一刀两断。一次挥砍切中 3 个以上水果会触发连斩，获得额外分数。

| 模式 | 规则 |
| --- | --- |
| 经典 | 3 条命，不限时；漏掉水果扣一条命，切到炸弹立即结束 |
| 街机 | 60 秒，炸弹扣 20 分；会出现冰冻、双倍、狂热三种特殊香蕉 |
| 禅意 | 90 秒，没有炸弹，适合练习刀法 |

- 每切中一个水果 10 分，约 8.5% 概率触发「会心」，分数 ×2。
- 水果按实际刀线偏心切开；切下来的果块还能继续切（最多 4 刀 / 16 块）。同一刀里，刀尖还没离开水果切前范围时，不会重复切刚切出的果块；刀尖离开范围后，同一刀不用抬手也能继续切。只有整果第一次切开计分，继续切碎块只给果汁和音效反馈，不重复计分。
- 特殊香蕉：冰冻（水果减速 5.5 秒）、双倍（得分 ×2，持续 8 秒）、狂热（水果暴增 4.5 秒）。
- 每个模式保留本地前 5 成绩；标题页还会显示生涯斩果数、对局数和最高连斩。
- 音效开关、暂停、返回游戏厅都在界面内完成。

## 操作

- 鼠标：按住左键拖动切水果。
- 触摸：手指按住屏幕划动。
- 键盘：`Enter` 开始 / 确认，`1` `2` `3` 选择模式，`P` 或 `Esc` 暂停 / 继续，`M` 静音，`R` 结算后重开。
- 嵌入总站时，游戏会向父页面发送 `lowpoly:ready` 和 `lowpoly:exit` 消息。

## 开发

需要 Node.js 20+。

```powershell
npm install
npm run typecheck
npm run build
npm run stage
python -m http.server 8765 --directory site --bind 127.0.0.1
# 打开 http://127.0.0.1:8765/
```

`npm run check` 会依次执行类型检查、打包和暂存。

- 入口：`index.html` + `styles.css`
- 源码：`src/*.ts`，由 esbuild 打包到 `dist/game.js`
- 产物：`site/`（`stage` 脚本生成，不提交）
- 封面：`cover.svg`（矢量，无外部图片）
- 游戏体积约 168 KB，不依赖运行时网络请求。
- 果块在切出瞬间把裁切和切面烘焙成一张离屏图，运行时每块每帧只画一次，所以多段切不会逐帧重复做裁切和渐变；墙面果汁污渍也采用同样的烘焙方式。
- 尊重系统的「减少动态效果」偏好：关闭背景尘埃/落叶并减少粒子；切果声按水果类型变调，并限制同时发声数量。

## 架构

| 文件 | 作用 |
| --- | --- |
| `src/main.ts` | DOM 外壳、标题页 / HUD / 暂停 / 结算、输入、存储、iframe 消息 |
| `src/game.ts` | 一局游戏的状态机、物理、生成、命中、计分和 Canvas 渲染 |
| `src/fruits.ts` | 程序化低多边形水果 / 炸弹 / 香蕉精灵，切面绘制 |
| `src/background.ts` | 夜间道场背景，烘焙静态层 + 动态尘埃 / 灯笼光 |
| `src/effects.ts` | 果汁、墙面污渍、冲击波、飘字、震屏、全屏闪光 |
| `src/blade.ts` | 刀锋轨迹、渐隐、命中线段 |
| `src/audio.ts` | WebAudio 合成音效与氛围音乐 |
| `src/util.ts` | 数学、颜色、存储辅助 |

`Game` 不直接操作 DOM：界面通过 `GameEvents` 和 `getHud()` 快照读取状态。游戏循环在 `main.ts` 里用 `requestAnimationFrame` 驱动。

## 调试

开发时可以在控制台使用：

```js
__fruitNinja.start('arcade')
__fruitNinja.state()
__fruitNinja.spawn('fruit', 'watermelon', 300, 300)
__fruitNinja.spawn('banana', '', 300, 300, 'freeze')
__fruitNinja.slice(200, 300, 400, 300)
__fruitNinja.loseLife()
__fruitNinja.expire()
__fruitNinja.finish()
```

URL 参数：`?mode=classic|arcade|zen` 预选模式；加上 `autostart=1` 会自动开始（自动开始时浏览器可能仍需一次点击才允许音频）。

## 素材与版权

- 《水果忍者》（Fruit Ninja）原作版权归 Halfbrick Studios 所有。
- 本项目是非官方、非商业的同人学习项目，不使用原作的图片、音频、字体、代码或关卡资源。
- 所有水果、炸弹、香蕉、背景、刀光、粒子和音效均在运行时由代码程序化生成。
- 项目代码用于学习交流；请勿用于商业发行。若权利方有异议，会立即调整或下架。

## 部署

游戏由总站 `lowpoly-game` 通过 submodule 接入，总站 CI 会执行 `npm ci` → `npm run build` → `npm run stage`，再把 `site/` 复制到总站产物中。本仓库也提供了独立的 GitHub Actions 构建检查（`.github/workflows/build.yml`）。
