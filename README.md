# 溢彩 CHROMA RUSH

> 从黑白线稿，驶入溢彩世界 · Paint the world at full speed.

一个艺术风格的未来赛车概念 Demo：世界以**黑白手绘线稿**开场，像一本未画完的素描本。驾驶独特的未来赛车收集**颜料球与发光色彩碎片**，车身随收集逐件上色——从线稿渐变为金属漆面、霓虹涂装与真实反光；城市、天空与赛道也随之从草图变为**黄昏霓虹的电影感世界**。随时按键在 **3D 立体赛车**与 **2D 手绘纸面**两个次元间切换，切换瞬间伴随线条重组、纸面翻转与赛车跃入三维的视觉特效。

An art-style futuristic racing concept demo: the world starts as a hand-drawn
black-and-white sketch. Collect paint orbs to colorize the car part by part —
ink lines give way to metallic paint, neon accents and glossy reflections —
while the city, sky and road bloom into a cinematic dusk-neon world. Switch
between **3D racing** and a **2D hand-drawn paper mode** at any time, with a
page-flip / line-redraw dimension transition.

## 怎么玩 · How to play

**双击打开 `index.html` 即可游玩** — 无需安装、无需联网、无需构建。
**Double-click `index.html`** — no install, no network, no build step.

| 按键 Key | 作用 Action |
|---|---|
| `Enter` | 开始 Start |
| `←` `→` / `A` `D` | 转向 Steer (3D) |
| `↑` `↓` / `W` `S` | 换行 Hop lanes (2D) |
| `Space` | **2D / 3D 次元切换 Dimension switch** |
| `Shift` | 氮气加速 Boost（金色颜料球与金环充能）|
| `P` | 暂停 Pause |
| `M` | 声音开关 Mute |
| `R` | 重新开始 Restart |

**目标 Goal**：收集颜料把「溢彩度」推到 **100%**。每个阶段都会解锁新的视觉层：
车轮上色 → 车身溢彩 → 霓虹苏醒 → 曲面镀光 → 光轨展开 → **溢彩完成 FULL CHROMA**。
小心墨渍障碍（掉漆减速），金环与金球为氮气充能。两个次元共享同一条溢彩进度。

## 截图 · Screenshots

| | |
|---|---|
| ![title](docs/screenshots/01-title.png) | ![3d sketch](docs/screenshots/02-3d-sketch.png) |
| 标题 Title | 3D 线稿世界 Sketch world |
| ![2d sketch](docs/screenshots/03-2d-sketch.png) | ![flip](docs/screenshots/04-flip-mid.png) |
| 2D 纸面模式 Paper mode | 次元翻页 Dimension page-flip |
| ![3d mid](docs/screenshots/05-3d-mid.png) | ![2d color](docs/screenshots/06-2d-color.png) |
| 半溢彩 Mid colorization | 2D 全彩 Paper world in color |
| ![chroma](docs/screenshots/07-3d-chroma.png) | ![celebrate](docs/screenshots/08-celebrate.png) |
| 溢彩世界 Full chroma | 溢彩完成 Celebration |

## 技术 · Tech notes

- **Three.js r147**（UMD 构建，已 vendor 至 `lib/`），经典 `<script>` 加载，可直接从 `file://` 运行；全程零网络、零外部资源。
- **所有素材均为程序生成**：赛车由基本几何体 + 截面挤出建模；纸张纹理、天空、楼宇立面、2D 手绘城市与赛车贴图全部由 2D canvas 即时绘制；音效（引擎、收集音阶、翻页声、和弦）由 WebAudio 合成。
- **线稿渲染**：白色实体 + `EdgesGeometry` 墨线（含抖动双描线），纸纹理叠加 + 暗角。
- **上色机制**：车身按部件用**裁剪平面（clipping plane）扫过**实现"颜料填充"；世界共享一个 `onBeforeCompile` 补丁材质，由推进的**涂色波前**（uniform 驱动）把纸色混合为彩色 + 窗灯发光。
- **赛道弯曲**为纯视觉的顶点着色器弯折（z² 位移），玩法与碰撞保持在直线空间。
- **2D/3D 切换**：离场画面快照到 RenderTarget，贴在 CPU 卷曲的"翻页"四边形上翻转；墨线以 `aDraw` 顶点序 + 全局 uniform 从车身向外**重新描绘**。
- 预算：≤100 draw calls（典型 ~35），无阴影贴图，全部特效池预分配，主循环零分配。
- 调试钩子：`window.__debug`（`setPaint` / `forceMode` / `startTransition` / `freeze` / `step` / `getState`），用于无头浏览器截图验证。

## 开发 · Development

```bash
# 可选：本地服务器（直接双击 index.html 也可以）
python3 -m http.server 8000

# 逻辑单元测试（progression 为纯逻辑模块，可在 node 下运行）
node -e "const P=require('./src/progression.js'); /* ... */"
```

源码结构（按加载顺序）：`util` → `input` → `audio` → `textures` → `shaderpatch`
→ `fx` → `car` → `world` → `paper2d` → `transition` → `progression` → `hud` → `main`。
