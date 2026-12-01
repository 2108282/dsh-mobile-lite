# 同会话短暂重连：保留最后成功显示

## 历史会话编辑器焦点补丁（1.0.11）

仅支持 **DSH 0.2.3-alpha.3**。本版在同一 `command-menu-focus.mjs` 部署事务中保留 1.0.10 菜单补丁，并增加 `ComposerContentEditable.tsx` 及对应 `lib/client.js` 的绑定保护；不叠加第二份浏览器产物备份。

Session 复用的 Lexical 编辑器保留模型选区；`setRootElement` 绑定 DOM 时会直接提交完整重绘，绕过普通编辑器 update 的外部选区保护。同步 DOM 选区可能使 Android WebView 聚焦输入框并唤起输入法。移动插件样式存在且匹配 `(max-width: 1023px) and (pointer: coarse)` 时，本补丁在绑定前移除输入节点自身继承的焦点，保存编辑能力、暂时关闭编辑能力完成 root 绑定，再用 `finally` 恢复。原有 editable prop 同步 effect 保持不变。解绑时仅移除该输入节点自身的焦点；不抢其他控件焦点，不清除模型选区、草稿和撤销历史，不修改用户点击输入框及键盘导航的处理器。桌面和插件停用时沿用原绑定路径。

本实现针对当前 Composer 使用的节点；未使用 Lexical named slots。未来增加 named slots 或升级宿主时，须重新检查 `setEditable` 是否会额外触发选区同步。仅跳过 selection focus 的 tag 不足以阻止 Chromium 设置 DOM 选区时的隐式聚焦；提前进行空 update 的 tag 也可能在 root 绑定前被消费。

升级本机已有 1.0.10 部署时，先运行未修改旧脚本的 `--restore`，核对所有目标回到记录的 `before`，再完整归档旧脚本、部署记录、`originals/`、`staged/` 和验证记录。本次归档在 `command-menu-focus.local/archive/v1.0.10/`，仍保留更早的 1.0.9 归档。禁止直接改写旧记录的 `after` 绕过检查。无已有部署的安装可直接使用新脚本。

```bash
npm run patch:command-menu
npm run test:command-menu
npm run test:editor-root
npm run patch:command-menu:apply
npm run build
```

随后通过插件管理重新加载移动插件并刷新现有页面。回退仍使用 `node patches/command-menu-focus.mjs --restore`，统一恢复全部三个目标；再重新加载插件并刷新页面。所有原始备份和候选仅存本机，不发布。源码 AST 及布局 effect 的唯一形状必须吻合；版本、哈希和排他锁保护与菜单补丁相同。

自动检查包含 47 项菜单/部署保护检查和 28 项绑定生命周期检查：直接执行真实源码与浏览器产物中的 effect 回调，用测试替身核对绑定顺序、移动/桌面/停用分支、外部焦点、编辑能力恢复、异常恢复和解绑流程，并检查修改范围及语法。它们不能证明 Android 输入法、真实 DOM 选区及非空草稿光标的实机表现。

本机部署：三个安装目标 SHA-256 均吻合新记录，重复 apply 正确返回已应用；原 1.0.10 菜单变换与归档逐字节一致。插件管理重新加载返回 `application: applied`、无警告，Host 入口包含 conversation 的 `clientModules.rebuilt`。构建、`git diff --check` 和 26 文件的发布白名单检查通过。手机前台已切到其他应用，本次未切回或刷新 DSH，因此历史会话重新打开、输入法及非空草稿恢复尚未列为实机通过；返回 DSH 后须刷新现有页面一次再验收。本机详情保存在不发布的 `command-menu-focus.local/verification.json`。

## 命令菜单焦点补丁（1.0.10）

此补丁独立于下方的旧版重连补丁，仅支持 **DSH 0.2.3-alpha.3**；不要为使用本功能运行旧版重连补丁。

- `command-menu-focus.mjs` 仅修改宿主 `dsh-client-ui-conversation` 的 `InputBar.tsx` 和对应 `lib/client.js` 中“+”按钮的处理器及专用插入范围引用。共享工具栏处理器、菜单选中回调和草稿写入保持不变。
- 插件样式标记存在且匹配 `(max-width: 1023px) and (pointer: coarse)` 时，主指针按下“+”先保存 Lexical 模型插入范围，再阻止默认行为并将焦点移至按钮。鼠标兼容事件保留同一范围，点击用该范围切换菜单，取消指针操作时清除快照。这样也覆盖编辑器仍有 DOM 焦点但输入法已手动收起的情况；已打开的输入法会随焦点转移收起。桌面和插件停用时沿用原逻辑。
- 当前宿主编辑器已经用 `SKIP_DOM_SELECTION_TAG` 保护未聚焦时的程序写入；选择命令、文字和引用仍走原有范围和草稿版本校验。直接点击输入框继续正常编辑。
- 键盘/辅助技术产生的非指针激活（`click.detail === 0`）保留原来的编辑器聚焦，使方向键和 Enter 仍由编辑器菜单键图处理。此补丁不修改业务弹窗自身的焦点恢复策略。
- `command-menu-focus.local/` 存放本机备份、候选和 SHA-256 部署记录，忽略且不发布。应用前检查 CLI 与目标包版本、唯一 AST 目标和文件哈希；每个目标写入前再次核对刚校验的哈希，apply/restore/stage 共用排他锁。此锁只约束本脚本，不能阻止任意外部进程并发改文件。重复应用不覆盖；回退遇到其他修改会拒绝。
- 从 1.0.9 迁移须先用未改动的旧脚本 `--restore`，核对宿主恢复到 `before` 哈希，再将旧 `deployment.json`、`originals/`、`staged/` 及旧脚本归档到本机目录后生成新部署记录。此次旧记录保留在 `command-menu-focus.local/archive/v1.0.9/`，原始备份未丢弃。

在插件目录执行：

```bash
npm run patch:command-menu
npm run test:command-menu
npm run patch:command-menu:apply
npm run build
```

通过插件管理重新加载本地插件，以 `clientModules.rebuilt` 发布宿主新产物，再刷新现有页面一次，无需重启 DSH。应用后可再次执行测试，脚本会核对备份与部署哈希。回退：

```bash
node patches/command-menu-focus.mjs --restore
```

回退后同样重新加载插件并刷新页面。宿主升级会覆盖补丁，应先核对新版本，不得跳过版本检查。单元检查覆盖真实源码和 bundle 的按钮处理器、保留范围、移动/桌面/停用分支及其他字节不变；不能代替手机输入法、菜单插入和可访问性的实机验证。

本机 1.0.10 验证：45 项处理器/语法/字节范围/部署写入保护检查通过，构建与发布白名单检查通过；两个安装目标与部署记录哈希一致。插件管理停用、启用均返回 `changed: true`、`application: applied`、无警告，手机现有页面已刷新。手机坐标触摸观察到空草稿仍聚焦且软键盘收起时，按“+”能正常打开菜单并移除编辑器焦点，不唤起键盘；菜单关闭及未聚焦再打开也已观察。手机输入工具向 contenteditable 写测试文字后回读仍为空，未重复写入或发送消息，因此非空草稿中段/选区的插入准确性仅有处理器单元检查与源码审查，未列为实机通过。测试结束为空草稿、菜单关闭、键盘收起。本机详细记录在不发布的 `command-menu-focus.local/verification.json`。

---

本修复针对当前安装的 DSH 0.2.2-rc.5，配合移动端已启用的 dsh-mobile-lite；不修改首次加载和会话切换的产品流程。

## 原因与修改

- SessionManager.handleConnected 原来对每个 ProjectionValueStore 调 clear，导致统计、上下文和费用瞬间变为 undefined。
- 重连现在仍清空权威 rows 和水位；另存五个只读显示值：sessionStats、tokenUsage、contextPressure、contextBreakdown、queryBalanceCost。
- faceOf/get/values/seqOf 仍只读权威数据；仅 UI 会话适配器通过 displayFaceOf 读取旧显示。
- 新 sequenced 值替换旧显示；权威完整基线遗漏的能力、会话不存在或迁移状态清除显示缓存。缓存检查点不能覆盖此前已连线显示。
- 模型触发器按 directory 身份缓存最后确认的名称和推理级别；加载时禁用，失败后保留菜单重试。
- 权限触发器按 sessionId 缓存已确认显示。目录与会话基线无论谁先返回都保留旧按钮，期间禁用、关闭菜单与确认框，不把旧值用于授权或提交。
- 在桌面断点或未启用移动插件时，重连仍遵循原始行为。

## 文件与验证

- reconnect-display.mjs：先生成 staged 候选，--apply 校验安装版本并备份后部署，--restore 在已部署哈希仍吻合时回退。
- originals/：部署前的十个原始文件；deployment.json：精确目标与前后 SHA-256。
- staged/：与部署产物一致的候选源码及浏览器脚本。
- test-reconnect.mjs：执行源码和实际 bundle 内类的恢复、替换、隔离检查，并检查所有浏览器脚本和 TS/TSX 语法。
- verification.json：从现有 http://127.0.0.1:3080/plugins/events 取得资源图，再按实际公布的 URL 获取四个脚本的验证结果。

当前检查通过 22 项；实际服务四个资源均返回 200 且含修复。没有浏览器 DOM/控制台工具，尚未完成手机上真实短断线的视觉验证。原始 source map 对应上游发布产物，不对应本地补丁偏移。

## 应用与回退

脚本当前适配这台 Android 容器的安装布局：DSH 位于 `/usr/local/lib/node_modules/@deepseek-ai/dsh`，TypeScript 位于 `/usr/local/lib/node_modules/typescript`。其他安装路径需先调整脚本中的路径；不要直接跨版本应用。

在插件目录执行：

```bash
node patches/reconnect-display.mjs
node patches/test-reconnect.mjs
node patches/reconnect-display.mjs --apply
```

无参数只生成候选；测试通过后显式 `--apply` 才修改宿主文件。随后在 DSH 插件管理中重新加载移动插件，并刷新现有页面一次。

`originals/`、`staged/`、`inspection/`、`deployment.json` 和 `verification.json` 均是本机生成或检查文件，不提交仓库、不包含在发布包中。部署脚本会在目标机器重新生成备份与部署记录。

## 生效与维护

刷新现有页面一次，保证驻留的模型/权限组件和投影实例全部采用新实现。此后正常同会话短暂重连应保留读数，收到新值后直接替换。

本次涉及四个 DSH 宿主前端包，不是只改插件 CSS。工作区和实际安装副本的移动插件 Host 入口通过 clientModules.rebuilt 发布完成的浏览器产物，不重启 DSH 进程。

DSH 升级可能覆盖安装目录补丁；脚本明确拒绝在其他版本应用，需要重新核对源码，不应直接跨版本复用。

回退：在插件目录运行 `node patches/reconnect-display.mjs --restore`，然后重新加载移动插件以发布恢复的产物并刷新现有页面。若目标文件已有其他修改，脚本拒绝覆盖，需人工核对。
