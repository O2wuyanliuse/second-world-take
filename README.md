# SWT · Second World Take

这个世界，再来一条。

Windows x64 本地世界创作台。把人物、地点、原文、年表和地图放在同一张无限画布上。当前为 **v1.0 RC12，资料格式 23**。默认离线。可按次选择真实客户端、项目 MCP、文件夹或手动交接。未接入更新服务。自有代码、文字与美术的公开许可待权利人确认。

## 写下第一个世界

- 第一次打开，先选一种起点。手里有小说就点「从文稿开始」，想从零写就点「新建世界」，想先排时间就点「从年表新建」。
- 在画布底部输入人名，点「添加卡片」。有两张卡后，点第一张的「添加关系」，再点第二张。地图和时间轴在画布上方。点「创作台 → 作品设定」管理多部作品。
- 卡片里也能开子画布。点「＋ 引用」搜索已有卡片，左上角可返回。用「创作台 → 树形表格」批量修改，保存前可查看改动。误归档时从首页「已归档」点封面恢复。
- 在资料库选择文件，点「导入并整理」。逐张看原句，点「预览所选」再确认。需要连线或有多份设定稿时点「核对设定与关系」。本机规则会漏掉隐含信息，也会认错人，写入前请核对。
- 左下角「… 更多」集中作品设定、恢复点、备份、导出、外观与帮助。「更新与升级」只记住本机开关。AI 助手菜单独立，打开不会发送内容。
- 风格与配色可以任意搭配。选「水墨」和「深色模式」可使用夜景与浅竹影。首页配色与世界配色分别保存，风格在本机通用。

详见[使用与恢复](release/使用与恢复.md)。请把候选版解压到新的可写目录。保留原程序与原数据，勿覆盖旧版或使用真实稿件测试。

## 让对话端调用 SWT

从首页或画布打开「AI 助手 → 连接当前对话」，核对本次共享范围，生成独立协作项目。SWT 运行时，支持 stdio MCP 的工作台可以读取 swt_state，再以 swt_create_world 或 swt_submit 提交一次带版本的计划。项目含 Codex、WorkBuddy、ZCode 的本地配置。请先核对命令再打开项目。Codex 的 Stop 钩子可选。只有文件读写权限的助手可按 AGENTS.md 逐轮处理 swt-state.json 并提交提案。旧会话不会自动接管，普通聊天不会自动导入。可提议卡片、关系、追加正文、改名、事件改年和图片归位。默认逐轮核对。需要直接同步时，打开「自动应用本次对话的修改」。每个有效提交按一轮保存，可点「撤销」整批撤回。切换世界、主动断开或满一小时后授权结束，重新连接默认关闭。请只把目录交给可信工作台，能向项目写入的程序也能提交修改。

在已打开的世界中，「工具协作 → 检测本机助手」只读取常见程序入口和版本。找到程序不表示已登录或模型可用。直连会启动客户端，可能联网和消耗额度。Codex 可手选模型或明确选用 CLI 账号默认模型，并可按次使用 Windows 本机代理。千问 Go 和豆包工作可尝试独立任务文件夹。豆包工作预填需自行发送，使用前请核对目录。测试默认使用隔离数据和离线替身。

## 本地开发

Windows x64、PowerShell 7、.NET Framework 64 位编译器、系统 SQLite、WebView2 Runtime、Node 24 与 Edge。先按[开发与许可](release/开发与许可.md)准备离线依赖。在空的 CI 环境可用 scripts/prepare-ci.ps1 联网准备公开依赖。测试包解析路径仅设置在当前进程。

```powershell
$env:NODE_PATH = (Resolve-Path 'deps/test/node_modules').Path
./check.ps1 -FirstUseTrial -Browser
./package.ps1 -FirstUseTrial -ReleaseFiles -Archive local.zip
Expand-Archive -LiteralPath dist/local.zip -DestinationPath build/unpacked
node tests/browser.mjs --packaged
```

检查会运行合成资料的存储、规则、浏览器套件并生成三个随包样本。单独编译用 `./build.ps1 -SmokeBuild -FirstUseTrial`。不启动普通开发客户端、真实助手或探针。运行前使用新工作目录，解包路径和包名不能与已有结果冲突。

## 修改前从这里查

[功能和复用索引](docs/maintain.md) · [贡献流程](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [组件与许可](release/开发与许可.md)

`release/ui-files.txt` 列出前端运行文件，分发时再与源目录、产物及摘要核对。`release/source-files.txt` 逐项列出清洁源码。运行 `./scripts/export-source.ps1 -Archive source.zip` 只导出这些文件，产物位于 build。仓库不收集运行数据、依赖缓存、私人材料或开发交接。
