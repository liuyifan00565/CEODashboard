更新时间: 2026-07-15 15:25 CST
更新内容: 将停用的 3D、旧版 2D 和生成参考素材移出 public，仅保留浏览器运行时需要的福小客资源。

# 福小客 Live2D 桌宠接入说明

左下角福小客小人保留原有 sprite 帧动画作为默认展示和兜底层。Live2D 只作为可选增强层挂在 `MascotSpriteStage` 内，不接管点击事件，也不修改点击小人打开 AI 经营分析对话框的逻辑。

## 资产位置

- `cockpit/public/live2d/live2dcubismcore.min.js`
- `cockpit/public/live2d/fuxiaoke/fuxiaoke.model3.json`

当前仓库包含一套项目本地 rig:

- `cockpit/public/live2d/fuxiaoke/fuxiaoke.model3.json`
- `cockpit/public/live2d/fuxiaoke/fuxiaoke.moc3`
- `cockpit/public/live2d/fuxiaoke/motions/*.motion3.json`

这套资源的 `model3.json` 是入口清单，`.moc3` 是本地 renderer payload，不是 Cubism Editor 导出的二进制骨骼模型。若替换为真实 Cubism 模型，`fuxiaoke.model3.json` 引用的二进制 `.moc3`、纹理、动作、表情和物理文件应放在同一模型目录或其子目录内，并保持 JSON 中的相对路径可用。

## 加载与降级

前端会先检查同源本地 rig、Live2D Core 与模型入口文件是否存在，并拒绝把 HTML fallback 当成模型资源。检测和加载期间，外层 sprite 保持静态首帧；只有确认本地 rig 与真实 Cubism 模型都不可用并进入 fallback 后，sprite 自身的帧动画才会启动，避免启动时出现 sprite、rig 与过渡层多套动画短暂叠加。Sprite fallback 与本地 rig 共用同一套毫秒级时间线解析：待机循环为 5.28 秒，每轮只短暂使用一格闭眼帧；说话、思考和提醒在动作端点短停后再回摆；挥手、指引、庆祝和点击使用非匀速起势、主动作、短停和收势节奏。本地 rig 的动作切换不使用透明 ghost crossfade，而是用当前动作的 settle 帧和下一动作的 lead-in 帧组成单层 motion bridge。开启 `prefers-reduced-motion` 时不启动持续时间线或 bridge，只显示目标动作的稳定代表帧。

现有本地 rig 仍是离散帧 renderer，不会在不同姿势之间生成真实骨骼形变。若需要连续的关节插值、物理和表情混合，仍需替换为 Cubism Editor 正式导出的模型与动作资源。

任一文件缺失、内容类型异常、Cubism Core 初始化失败或模型加载失败时，组件会保持 sprite 小人可见并把状态切到 fallback。此过程不影响左下角入口点击，也不会隐藏原有小人。

## 禁用素材

白模、灰模、预览图和旧版 2D 素材保存在 `tools/mascot-assets/`，不进入 Vite 的 `public` 或部署产物。正式福客小人只允许使用 `cockpit/public/mascot-actions/` 的当前 sprite sheet，或 `cockpit/public/live2d/fuxiaoke/` 下的本地授权福客 Live2D 模型。

## 选型边界

当前看板是 Web/Vite 前端，因此优先采用 PixiJS + `pixi-live2d-display` 的浏览器渲染方案。完整 Electron/Tauri 桌宠项目适合独立桌面应用，但会额外引入窗口管理、托盘、Agent 通讯和打包链路，不适合直接嵌进现有仪表盘。

## 授权要求

只允许放入已确认授权可用于本项目的模型、纹理和运行时文件。来源不明、不可商用或禁止再分发的角色模型不要提交到仓库。
