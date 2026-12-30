# SWT 维护索引

从用户动作查实现。路径以源码根目录为准。表中 `--organize` 等参数用于浏览器专项，每次运行一个，例如 `node tests/browser.mjs --organize`。独立规则测试直接运行，例如 `node tests/outline.mjs`。浏览器测试需要先运行 `./build.ps1 -SmokeBuild -FirstUseTrial`。环境准备见[贡献指南](../CONTRIBUTING.md)。

## 本机助手与会话工具

--sync 以真实 stdio 子进程和合成 Stop 事件验证创建、编辑、图片、时间轴、拒绝、版本、回执和断开。src/AgentDirectory.cs 只识别入口，签名校验复用 DshTrust。src/SyncFolder.cs 限制项目和单次版本。src/Collab.cs 处理独立任务，ui/agentPlan.js 拒绝未知操作，ui/collabReview.js 通过已有 worldSession 提交。测试不可将程序检测写成成功调用。禁止读取聊天历史和凭据，请求范围与真实联调证据另记。

项目配置由 SyncFolder.Project 统一生成。swt_state 首次读取后在临时目录留本次工具读取标记，不能据此判断在线状态或模型能力。纯文件提交与 MCP 共用本轮编号和审批。liveLink.js 必须丢弃迟到查询并继续下一轮，tests/sync.mjs 用延迟返回时的手动保存固定反例。改名和改年只在同步核对界面提供，按原数组下标回传实际采纳项。手选程序名和签名权限分开检查，豆包工作与普通豆包分别使用 chat 与 doubao。

RC11 的 Codex 直连由 Collab.Plan 冻结手选模型或明确的账号默认选项。本机代理必须显式选择，预览与启动时校验同一回环地址，失败不回退。CodexTurn.Launch 只对本次子进程设置 HTTPS_PROXY。豆包工作预填由 Bridge 校验桌面宿主，Collab.DoubaoLink 只编码委托目录和固定指令，禁止任意网址或自动发送。tests/ToolTests.cs 与 tests/sync.mjs 覆盖代理范围、预填参数和非桌面拒绝。

RC12 在 ui/liveLink.js 管理本次自动写入授权，默认关闭。src/SyncFolder.cs 持有真实开关，不能用改写共享文件获得授权。切换方式换票，已暂停的提案关闭自动后保留待审。状态文件 until 使用 Unix 毫秒。ui/workspace.js 切换世界即断开。ui/collabReview.js 复用图片解码和总量检查，自动流程复用 suggestions、writeSuggestions 和同一个 session.commit。旧版只支持逐项核对，自动模式仍把失败整批留给人工处理。用 --auto-sync 验证多轮、改稿、撤销、回执、手动恢复与断开，用 --sync 验证默认行为。tests/ToolTests.cs 另测主机权限。

## 从空白世界复验

用 --novice 和 tests/novice.mjs 复验从带图人物卡起步的路径。只使用工程自带图标作为合成附件。覆盖单卡连线提示、取消连线、子画布搜索与引用、误点移除、表格筛选、事件、分组推演、地理清单、作品面板与导出，以及归档后恢复。补充 --time-first、--branches、--seed、--fusion 和 --independent 复验取消和重开。

- ui/ui.js 的 guardExit 复用原地图退出保护。普通表单用 guardDraft 对照输入、复选项及地图坐标，换页时通过 modal 的清理参数解除。卡片附件继续使用 guardObjectForm，候选和作品沿用各自的持久化流程。
- ui/canvasGestures.js 的 linkMode 管连线起点与退出。引用按实际卡片尺寸找空位。ui/inspector.js 单独处理当前推演，顶栏保留多选一起推演。
- ui/study.js 的 tableResults 同时查已保存和未保存内容。树形表格只在整批确认后写入，切列和筛选均不提交。地图清单由 ui/mapView.js 生成，ui/roundtrip.js 按本机草案来源区分，不要把未关联卡片的地图标成丢失来源。

## 一次编辑经过哪里

[ui/app.js](../ui/app.js) 的 `connect` 装配界面和宿主。每次接入已有能力时，先看这里给调用方传了哪些函数，再决定是否需要新接口。

| 动作 | 首先查看 | 不能破坏的行为 |
| --- | --- | --- |
| 打开、切换或关闭世界 | [ui/workspace.js](../ui/workspace.js) 的 `openWorld`、`closeTab`、`flushClose` | 关闭前等待未完成的视图写入。失败或仍在编辑时保留窗口 |
| 保存草稿、镜头或选择 | [ui/worldSession.js](../ui/worldSession.js) 的 `dirty`、`flushViews`、`retry`，以及 [src/WorldStore.cs](../src/WorldStore.cs) 的 `SaveView` | 按世界保存。回执只能清除与发送时相同的快照，不能清空后来输入的文字 |
| 改变对象、关系或资料 | [ui/editorCommands.js](../ui/editorCommands.js) 与 `createWorldSession` 返回的 `commit` | 在同一次编辑里完成相关修改。避免直接改当前画布的图数据后再等待保存 |
| 跨越桌面边界 | [ui/desktopBridge.js](../ui/desktopBridge.js) 的 `createDesktopBridge`，以及 [src/Bridge.cs](../src/Bridge.cs) 的 `Execute` | 请求编号匹配回执。世界身份和预期修订另行核对。测试见 `tests/bridge.mjs` |
| 校验、持久化与撤销 | [src/WorldStore.cs](../src/WorldStore.cs) 的 `Current`、`Change`，以及 [src/Database.cs](../src/Database.cs) | 过期修订拒写。写入失败应保留原世界。撤销、重做后再根据结果更新界面 |

**回执归属**　弹窗中的异步任务优先用 [ui/ui.js](../ui/ui.js) 的 `dialogTask`。多步操作用 `dialogSession` 和 `dialogError` 核对归属。世界可能已经保存，但原弹窗已被替换。此时 `commit` 可能返回 `false`。调用方应停止收尾，不能关闭新表单、重复提交或自行推断已回滚。用 `--health` 验证旧任务成功和失败两种情况。

## 从功能找代码和测试

### 界面与画布

| 功能 | 首选实现 | 检查入口与反例 |
| --- | --- | --- |
| 首页、世界配色、本机画面风格 | [ui/appearance.js](../ui/appearance.js) 的 `preferences`、`applyAppearance`、`paletteName`，世界字段校验见 `src/Studio.cs` | `--appearance`。切换预览再按 Esc，世界修订与节点内容不变。只改本机偏好也不产生世界编辑 |
| 本机界面偏好 | [ui/preferences.js](../ui/preferences.js) 的 `readPref`、`remember` 读写原键。工作台使用带既有前缀的 `recall`、`keep` | `--appearance`、`--controls`。本机存储不可用时提示本次运行有效。禁止将草稿、授权或世界编辑放入此临时存储 |
| 卡片底纹、纸张、水墨 | `ui/appearance.css` 定义色板，`ui/coast.css` 选取 `ui/motifs.svg` 的图案，`ui/paper.css` 只处理羊皮卷浅底，水墨装饰随色板切换，首页插画见 `ui/ink.svg` | `--appearance`、`--feedback`。简洁模式隐藏卡片装饰。检查照片与底图原色、远景、浅底悬停和读者版独立配色 |
| 更多菜单、助手入口、更新离线 | [ui/assistantMenu.js](../ui/assistantMenu.js) 的 `initAssistantMenu`、`bindMenu`、`bindUpdatePreference`。测试复用 `tests/aiMenu.mjs` 的 `moreAction`、`assistantTask` | `--controls`、`--creation`。展开菜单不发送请求。更新开关目前只保存本机偏好，开关两端均不发起检测 |
| 按钮、键盘焦点、错误与提示 | `ui/ui.js` 的 `button`、`tool`、`modal`、`notice`，视觉规则见 [ui/controls.css](../ui/controls.css) | `--controls`、`--first-use`。Tab 移动焦点不能切换工具。输入法选字不能触发提交 |
| 画布手势和镜头 | `ui/canvasGestures.js` 的 `startDrag`、`moveDrag`、`endDrag`，`ui/canvasCamera.js` 的 `CanvasCamera`，`ui/overview.js` 的 `initMotion` | `--canvas`、`--profile`、`tests/canvasGeometry.mjs`。缩放后拖动应按画布坐标落点，中途失焦不留下半次移动 |
| 局部画布、固定引用、跨图定位 | `ui/local.js` 的 `layoutFor`、`placeHere`、`navigate`，`ui/canvas.js` 的 `locateWorkNode`，`ui/studio.js` 的 `bindTrail` | `--feedback`、`--removal`。移除局部引用保留根对象。返回时恢复来源镜头 |
| 面板、档案、树形表格 | `ui/studio.js` 的 `initStudio`，`ui/sheets.js` 的 `sheets`，`ui/study.js` 的 `archiveCard`、`register` | `--studio`、`--roads`。移动和折叠面板不能复制对应的世界对象 |
| 图片、详情、历史反馈 | `ui/images.js` 的 `readImage`、`previewImage`、`viewer`，`ui/inspector.js` 的 `inspect`，`ui/historyFeedback.js` 的 `historyAction` | `--first-use`、`--feedback`、`tests/historyFeedback.mjs`。切换封面保留原件，撤销提示对应实际动作 |

格式 23 的「深色模式」沿用存档键 `海湾`，第四个世界配色沿用存档键 `琥珀`，界面显示「羊皮卷」。水墨是本机画面风格。风格选择器只改装饰，不得覆盖界面调色变量或 color-scheme。--appearance 逐项比对首页与世界各 16 种组合。--controls 校验左下菜单与时间轴无碰撞。添加视觉变体前先判断是否需要随世界备份，避免把界面显示名直接写进存档。

### 资料、说法与离线整理

| 功能 | 首选实现 | 检查入口与反例 |
| --- | --- | --- |
| 文件导入、目录任务 | `ui/sourceReader.js` 的 `suggest`、`extract`，`ui/materials.js` 的 `save`，批量任务见 `ui/queueRunner.js` 与 `src/ImportQueue.cs` | `--import`、无参数浏览器套件、`tests/QueueTests.cs`。损坏文件只影响对应条目，原件不改写 |
| 候选生成、原句定位 | [ui/outline.js](../ui/outline.js) 的 `outline`、`sentences`、`infer` 和 `labelled`。章节沿用 `ui/relocation.js` 的 `headings` | `tests/outline.mjs`。检查重复句、表情字符、超长句、推测语气、代码块和待提取页 |
| 基准与章节交叉核对 | ui/crossView.js 从 sourceBlocks 读取选中快照，ui/crossCheck.js 复用 outlineSentences 与章节位置，ui/crossReview.js 逐项核对及拆分 | node tests/crossCheck.mjs、--cross。检验引语、传闻、否定、版本差异、选段与过期回执。 |
| 自动布局、关系和证据 | ui/graphPlan.js 的 planGraph、writePlan，ui/graphPreview.js 用同批几何预览。复用 layoutFor、addNode、commit 和 evidence.reader | node tests/graphPlan.mjs、--cross。检查固定引用、根与局部、同名、重复导入、撤销和失败回滚。 |
| 核对和写入设定 | [ui/organize.js](../ui/organize.js) 的 `organizeSources`、`scan`、`review`、`write`，对象创建复用 `EditorCommands.addNode` 与 `ui/canvas.js` 的 `freeSpot` | `--organize`。同名时由用户改名或指定已有对象。追加说法保留原正文，失败后可原地重试 |
| 证据与说法层次 | `ui/evidence.js` 的 `reader`、`ui/evidenceReader.js` 的 `locationText`、`ui/claimLayers.js` 的 `editLayer`、`src/Evidence.cs` 的 `CheckContent` | `--evidence`、`--layers`。出处要匹配对应版本的真实片段。角色发言与内容真值分开 |
| 版本比较和相似段落 | `ui/versionReview.js` 的 `reviewVersions`、`ui/relocation.js` 的 `locate`、`ui/similarity.js` 的 `buildIndex` 和 `search` | `--revision`、`--search`、`tests/relocation.mjs`、`tests/similarity.mjs`。不能只靠段号迁移出处，关键词相同不能证明内容一致 |

**自然叙事**　ui/prose.js 中的 readingContext 每份资料单独建立，供 ui/crossCheck.js 统一调用。普通整理与关系复核复用结果和出处坐标。不要按句重建第二套提取器。指代推测同时保留前句，默认不选，不能据此自动连线。关键词路径只摘录原句。修改规则时同时跑 tests/prose.mjs、--story、--cross 和 --organize。

**初次使用**　--arrival 从空白首页按可见按钮和实际文件选择器走到重开，另测窄窗遮挡、作品和分享。--library 检查阅读与回到原段，--map-care 测地图退出保护，--assist-care 测助手空状态、手动回复及导出。只用虚构文稿与离线模拟。

**取消与返回**　首页的资料和作品数量来自 WorldStore.Catalog 的当前快照，不读取原稿。「从文稿开始」复用同名世界前必须明确选择，取消选文件不删除世界。ui/crossReview.js 的 rememberComparison 只在这次弹窗流程里保留关系、拆分和筛选。原名、类型、全部出处一一对应且无冲突的卡片才能双向同步，不能用改过的显示名推断身份。正文中的动作和受事互证只形成待核人物线索。检查 tests/prose.mjs、--arrival、--story、--cross。画布直达分享和导出页分享分别返回来处，--privacy 验证范围与落盘字节。窄屏打开导出页时，分享按钮和隐私提示要留在首屏。读者版从导出页打开时，返回应恢复先前范围。

**改名与模拟预览**　ui/prose.js 的 refreshProfiles 通过本轮关系编号重算自动摘要。不要全文替换称呼或改动 anchor。ui/assistantView.js 的 materialPreview 只从宿主预览提取提问和卡片，完整请求仍可展开。不可根据本地世界补充未获准的正文。无参数套件复查原文、权限和预算。

**两个写入时机**　「导入并整理」先提交已选资料快照，再从已入库版本提取线索。「整理人物与设定」读取已勾选的来源，未勾选时只读当前资料。预览、过滤和核对都不创建节点。确认后一次提交整批勾选项，撤销该批仍保留导入的资料。

**证据坐标**　同一来源的 `source` 和快照键 `key` 都要匹配。`block` 是块序号，`start` 是块内 UTF-16 偏移。对文字出处，原块的 `text.slice(start, start + excerpt.length)` 必须等于 `excerpt`。修订「说法原意」只改说法，原始摘录不跟着改。已有出处的判重入口是 `anchorId`，不要按标题或相同句子全局去重。

### 年代、地图与作品

| 功能 | 首选实现 | 检查入口与反例 |
| --- | --- | --- |
| 年份切片、年代与事件 | `ui/timeModel.js` 的 `during`、`indexTime`、`slice`，`ui/eraRules.js` 的 `through`、`covers`、`changesForEras`，`src/Chronology.cs` 的 `TimelineSpan.Contains` | `tests/timeModel.mjs`、`tests/eraRules.mjs`、`--time-first`。已知起止的关系止年不含，年代另有包含末年选项。年份 0 有效 |
| 年表和画布互跳 | `ui/timeThreads.js` 的 `queueThreads`、`ui/canvas.js` 的 `followEvent`、`ui/almanac.js` 与 `ui/timeDock.js` | `--feedback`、`--creation`。索引线指向同一事件，查看另一年不增加正式关系 |
| 地图绘制与局部图 | `ui/mapView.js` 的 `openMap`、`mapTools`、`changeMode`，`ui/mapBoard.js` 的 `board`，`ui/mapRegions.js` 的 `frameRegion`、`mapPath` | `--map`、`--controls`、`--feedback`。浏览、折线和区域的当前工具互斥。图层选择单独核对 |
| 种子预览与路网 | `ui/seedView.js` 的 `queuePreview`、`ui/worldSeed.js` 的 `generate`、`ui/roadEngine.js` 的 `network` 与 `profile` | `--seed`、`--roads`、`--compatibility`、`tests/roadRules.mjs`。快速改参数后保存最新方案，不把无标尺像素当公里 |
| 作品设定、引用和条件 | `ui/works.js` 的 `openWorks`、`ui/scopeRules.js` 的 `reviewScopes`、`src/Reuse.cs` 与 `src/WorkCanvas.cs` | `--works`、`--reuse`、`--scope`、`--binding`。同名不能自动关联，同一来源的跟随与固定版本分别测 |
| 融合与独立副本 | `ui/fusion.js`、`ui/independent.js`，存储见 `src/Fusion.cs` 和 `src/Independent.cs` | `--fusion`、`--independent`。副本修改不能回写来源 |

### 交换、助手与恢复

| 功能 | 首选实现 | 检查入口与反例 |
| --- | --- | --- |
| 导出与分享 | `ui/worldFiles.js`、`ui/privacy.js` 的 `sharingText`、`diagnostics`、`ui/edition.js` 的 `readerEdition`、`src/ReaderPage.cs` | `--privacy`、`--studio`、`--exchange-json`。分享选段只保留所选范围，读者稿初始为空 |
| 助手授权、讨论和候选 | `src/AssistantPolicy.cs`、`src/Candidates.cs`、`ui/replySession.js` 的 `live`、`ui/discussionReview.js` 的 `reviewItem`、`ui/branches.js` 的 `rejectionImpacts` | `--assistant`、`--discuss`、`--rejection`、`tests/replyProtocol.mjs`。只用离线模拟。旧回执不能跨世界写入，拒收不自动重发 |
| 资料升级、恢复点与容量 | `src/Upgrade.cs`、`src/Recovery.cs`、`src/Snapshots.cs`，故障注入见 `tests/UpgradeTests.cs`、`tests/MigrationTests.cs`、`tests/MalformedTests.cs` | `--migration`、`--health`。验证坏输入拒绝、中断回滚、恢复重开和原件完整。容量专项用 `./build.ps1 -TestOnly -Capacity` |

## 两个修改示例

**增加「城镇」标注。** 先在 `tests/outline.mjs` 加入虚构段落「城镇：松渡。」和内容相同的代码块。预期只有正文产生地点线索。确认旧规则漏掉它，再在 `ui/outline.js` 的 `labels` 中添加映射。继续用 `--organize` 核对原文、重复来源和整批撤销。这个改动无需增加一类节点或一套导入器。

**调整地图按钮。** 在 `tests/controls.mjs` 里先点击「折线」，再按 Tab 移到「区域」。检查折线仍为 `aria-pressed=true`，区域只显示 `:focus-visible`。按 Enter 后才切换模式。交互状态从 `mapTools` 建立的 `syncMode` 读取，颜色和形制在 `ui/controls.css` 处理。避免把装饰字符拼进可访问名称。

## 打包复验

界面文件按相对 `ui/` 的路径列入 `release/ui-files.txt`，例如 `outline.js`。源码交付路径列入 `release/source-files.txt`。构建后由 `package.ps1` 独立核对实际界面路径、字节、依赖声明和样本摘要。不能只凭编译成功判断资源齐全。

在全新的可写目录操作。准备[固定版本的依赖](../release/开发与许可.md)，依次执行并核对退出码。归档名和解包目录必须未被占用。

```powershell
./build.ps1 -SmokeBuild -FirstUseTrial
node tests/browser.mjs --journey
node tests/browser.mjs --roads
./package.ps1 -FirstUseTrial -ReleaseFiles -Archive swt-check.zip
Expand-Archive -LiteralPath dist/swt-check.zip -DestinationPath build/unpacked
node tests/browser.mjs --packaged
```

前两个浏览器专项生成虚构样本和指纹。最后一个专项从解包目录加载界面，按 `build/manifest.sha256` 核对路径和内容，再实际恢复样本。若出现缺文件或摘要差异，先核对清单、源码和构建产物，再回到空目录复现。不得把手头的世界备份补进样本目录。

## 交付前回看整条路径

开发助手自查入口为 scripts/before-delivery.ps1。它只读本地证据，浏览器专项列表与 check.ps1 共用 tests/browserSuites.ps1。按用户提供的样例走一遍完整操作，查看真实预览、成图与重开状态。单测给出边界，不能据此单独判断实际交付体验。
