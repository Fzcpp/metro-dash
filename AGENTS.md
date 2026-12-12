# AGENTS.md — metro-dash

## 项目定位

`metro-dash`（地铁疾跑 3D）是 `lowpoly-game` 的第二个独立子游戏。原创低多边形三车道无尽跑酷，不含任何《Subway Surfers / 地铁跑酷》素材、角色、音乐或品牌名。

## 硬约束

- 运行时 UI 和文案保持全中文。
- 只使用原创/程序化资产；不引入外部 CDN、字体、贴图、音乐或原作资源。
- 角色、障碍、金币的正式模型在 `assets/models/src/*.forma`，用全局 `sculta` 导出 GLB；不要在 TypeScript 里重新手搭这些模型。
- 无尽赛道和城市是 `src/world.ts` 的运行时关卡生成器（布局块），不是固定关卡资源；修改时保持布局生成、回收和碰撞一致。
- 不提交 `node_modules/`、`dist/`、`site/`。GLB 是提交产物，构建/CI 不依赖全局 sculta。
- 游戏部署在总站 `/lowpoly-game/games/metro-dash/`，所有运行时路径必须相对。
- 退出按钮在 iframe 内通过 `postMessage({ type: 'lowpoly:exit', game: 'metro-dash' })` 交给总站；不要直接操作 `window.top`。
- 音频必须在用户点击开始后初始化，不能在页面加载时自动播放。

## 入口与接线

- `index.html` 是 HTML/UI 结构；`styles.css` 是视觉；`src/main.ts` 初始化 renderer/scene/camera、加载 GLB、绑定输入和主循环。
- `src/world.ts` 生成三车道赛道、城市、障碍、金币，处理速度、距离和碰撞。
- `src/runner.ts` 把 `metro_runner.glb` 的命名部件重新挂到运行时关节组上，驱动跑步/跳跃/滑铲/撞击姿势。
- `src/visuals.ts` 生成天空、星星、阴影和程序化标志；`src/audio.ts` 生成音效。

## 构建

```powershell
npm install
npm run build
npm run stage
```

- `npm run models` 仅在修改 `.forma` 后执行，需要全局 `sculta`；生成 `assets/models/generated/*.glb` 并提交。
- 改 `src/` 后 bump `index.html` 的 `game.js?v=NN`；改 `styles.css` 后 bump `styles.css?v=NN`。
- `npm run stage` 会校验 7 个模型 GLB 并复制到 `site/`。

## 模型

- 源文件：
  - `assets/models/src/metro_runner.forma`
  - `assets/models/src/metro_barrier.forma`
  - `assets/models/src/metro_overhead.forma`
  - `assets/models/src/metro_train.forma`
  - `assets/models/src/metro_train_ramp.forma`（橙色登车坡道）
  - `assets/models/src/metro_coin.forma`
  - `assets/models/src/metro_powerups.forma`（shield / magnet / x2）
- Sculta 使用 Z-up；导出 GLB 时自动转 Y-up。Three 里的 `x` 对应 sculta `x`，`y` 对应 sculta `z`，`z` 对应 sculta `-y`。
- 角色的部件名必须和 `src/runner.ts` 的 `attach` 列表一致（torso/head/arm_l/…）。
- 改了模型后先 `npm run models`，再 `npm run build && npm run stage`，并在浏览器里看角色/障碍实际比例。
- 尺寸基准：角色碰撞高度 `1.68`、列车车顶 `2.50`、坡道长 `3.8`（`world.ts` 的 `train.top` / `RAMP_LEN`）。改列车/角色比例时同步车顶金币高度、坡道几何、墙跑高度和相机取景。

## 验证

没有自动化测试，必须做浏览器 smoke test：

1. 首屏 → 开始 → 跑动，角色朝向正确（背对镜头），跑步/变道动作正常。
2. 左右变道、跳跃、滑铲；跳跃中途按下也能立即下蹲/快速落地；手机滑动/底部按钮可用。
3. 三类障碍的碰撞和视觉尺寸一致：路障跳、闸门滑、列车可以躲开或跃上车顶。
4. 有橙色坡道的列车可以直接跑上车顶；普通跳跃不能上车顶。空中向长列车侧移动会飞檐走壁，跳跃可翻上车顶，车顶金币可收集。
5. 护盾抵挡一次撞击；磁铁吸金币；双倍得分结束不回扣分数。
6. 擦身而过触发加分和青色闪屏；新纪录在结算页显示。
7. 金币收集、得分、距离、最高分、音效开关（含背景音乐）、暂停/继续/重开；开始后有 synthwave 循环，暂停/结算停止。
8. 撞车 → 结算 → 再跑一次 → 状态和分数正确重置。
9. 嵌入总站 iframe 后加载 `/games/metro-dash/`，顶栏返回/重载/全屏可用。
10. 控制台无报错；窄屏/横屏下 HUD 和面板不溢出。

## 进一步文档

`README.md`、`lowpoly.json`、总站 `docs/GAME_SPEC.md`。
