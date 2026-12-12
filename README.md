# 地铁疾跑 3D

`LOWPOLY 游戏厅` 的第二个游戏：原创低多边形无尽跑酷。在霓虹地铁线上一直向前，变道、起跳、滑铲，躲开列车和路障，收集金币。

> 非官方、非商业的原创学习项目，与《Subway Surfers / 地铁跑酷》及其发行商无关联；没有使用其素材、角色、音乐或名称。

## 玩法

- 三车道无尽跑酷，速度随距离提升。
- 路障要跳过；低矮闸门要滑铲；列车可以变道躲开，也可以从车头的橙色坡道跑上车顶。
- 不是所有列车都有坡道：普通跳跃上不了车顶。坡道前有引导金币，跑上去后能吃车顶金币并拿到车顶奖励分；从侧面贴住长列车会飞檐走壁，再按跳跃翻上车顶。
- 金币加分，最高分保存在本地。
- 三种补给：护盾（抵挡一次撞击）、磁铁（只吸附附近、且高度接近的金币）、双倍得分。
- 擦身而过会额外加分，并触发青色屏幕闪光。
- 跳跃带输入缓冲；滑铲随时立即触发，空中按下会快速下蹲并落地，跳跃也可以 cancel 滑铲。
- 支持键盘、手机滑动和屏幕方向键。

## 尺寸参考

- 角色碰撞高度 `1.68 m`，视觉模型约 `1.96 m`。
- 列车车身 `2.30 m`，车顶碰撞高度 `2.50 m`，车宽 `1.82 m`，高宽比约 `1.37`。
- 登车坡道长 `3.8 m`，从地面升到 `2.50 m`。
- 车顶约为角色视觉高度的 `1.28` 倍，接近原作“车顶明显高过角色”的比例。

## 操作

| 操作 | 键盘 |
| --- | --- |
| 左 / 右变道 | `A` `D` / `←` `→` |
| 跳跃 | `W` / `↑` / `Space` |
| 滑铲 | `S` / `↓` |
| 暂停 | `P` / `Esc` |
| 重开 | 结算界面 `R` / `Enter` |
| 音效开关 | `M` |

手机：左右滑动变道，上滑跳跃，下滑滑铲；也可以使用底部方向键。

## 本地运行

```powershell
npm install
npm run build
npm run stage
python -m http.server 8765 --directory site
# 打开 http://127.0.0.1:8765/
```

也可以直接由 `lowpoly-game` 总站构建，入口是 `games/metro-dash/index.html`。

## 资产

- 角色、三种障碍、金币和三种补给是正式的 Sculta 模型；橙色登车坡道、车侧攀爬扶手、车顶边缘标记都有独立源文件：
  - 源文件：`assets/models/src/*.forma`
  - 导出 GLB：`assets/models/generated/*.glb`（已提交）
  - 重新导出：`npm run models`（需要全局 `sculta` 命令）
- 无尽赛道、城市和霓虹窗是运行时关卡生成器拼装的布局，不使用固定关卡资源。
- 场景美术：接触网与馈线、站台安全线/栏杆、灯池、楼体霓虹条和招牌、漂浮尘埃粒子，以及轻量 bloom 泛光；窄屏自动关闭 bloom。
- 所有贴图、音效和 synthwave 背景音乐都是运行时程序生成，没有外部 CDN 或版权素材；音乐随距离轻微提速，暂停/结算时停止。

## 构建

```powershell
npm run build   # esbuild → dist/game.js
npm run stage   # 复制 index/styles/game.js + GLB 到 site/
npm run models  # 仅在修改 .forma 后需要
```

改了 `src/` 后要 bump `index.html` 里的 `game.js?v=NN`；改了 `styles.css` 要 bump 对应版本。

## 目录

```text
src/
  main.ts       应用外壳、UI、输入、主循环
  world.ts      无尽赛道/城市生成、障碍/金币、碰撞
  runner.ts     Sculta 角色的运行时骨骼与动画
  visuals.ts    天空、接触阴影、程序化材质/贴图
  audio.ts      声音合成
  config.ts     车道/速度/玩家尺寸
assets/models/
  src/          Sculta 源文件
  generated/    已提交的 GLB
tools/
  build_models.mjs  sculta → GLB
  stage-site.mjs    生成 site/
```
