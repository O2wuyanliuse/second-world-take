![SWT · Second World Take。这个世界，再来一条。归航时分的海港与灯塔。](.github/showcase/cover.png)

<p align="center">
  <b>Windows x64</b>　·　默认离线　·　简体中文　·　v1.0 RC12 候选版
</p>

<p align="center">
  <a href="release/使用与恢复.md">使用与恢复</a>　 ·　 <a href="#start">写下第一个世界</a>　 ·　 <a href="#ai">连接自己的 AI</a>　 ·　 <a href="CONTRIBUTING.md">反馈与建议</a>
</p>

# Second World Take

**北隘封山那年，一支商队还能在天黑前赶到镜湖驿吗？**

在 SWT 里，把商道画在地图上，把封山记进年表，再把驿站连到商队。写到下一章，点回那张卡，人物经过哪里、事件发生在哪一年、设定出自哪一段原文，都能接着查。

SWT 是给小说作者、编剧和世界观创作者用的本地创作台。你可以从一个名字开始，也可以带着已经写好的文稿来。

![松岬半岛的工作画布，地图、地点关系、年份与镜湖驿档案同时在场](.github/showcase/canvas.png)

*松岬半岛 · 地图、年表和地点档案可以放在同一张无限画布上。页面画面均来自虚构样例。*

<a id="start"></a>

## 写下第一个世界

当前是发布前候选版，尚未提供公开下载。已经拿到试用包的朋友，请在新目录打开 `SWT.exe`，先用虚构内容试一遍。旧版目录和备份请保留。

| 你的起点 | 第一步 | 接下来可以做什么 |
| --- | --- | --- |
| 只有一个念头 | 点「新建世界」，给港口起个名字 | 在底部添加守灯人和港口两张卡，从人物卡点「添加关系」，把他连到港口 |
| 已经有几章稿子 | 点「从文稿开始」，在资料库选择副本 | 导入并整理，逐条核对原句。遇到两种说法，保留出处再决定采用哪条 |
| 想先想清事情的先后 | 点「从年表新建」 | 写下第一次点灯的年份。选择时间轴上的年份，看那时的港口发生了什么 |

## 从山路到年表

| 一段路要走多远 | 一条航线何时重启 |
| :--- | :--- |
| [![在松岬半岛上预览金原至镜湖驿的路线和沿途高度](.github/showcase/route.png)](.github/showcase/route.png) | [![在灯塔群岛的时间轴上选中世界历 305 年的重启航道事件](.github/showcase/year.png)](.github/showcase/year.png) |
| 在地图上选择起点和终点，沿着路线查看地势。地形与路网用来辅助构思，实际通行条件留给你裁定。 | 改动事件年份，再回到时间轴看人物和地点。切换年份只是查看，撤销才会回退编辑。 |

点图查看原图。还可以从卡片进入子画布，将同一片海岸上的故事拆成城镇、组织和人物。需要换个走向时，先留一份恢复点或备份。

<a id="ai"></a>

## 连接自己的 AI

**「给他追加一句值夜规矩，同步到画布。」**

打开右上角「AI 助手 → 连接当前对话」，选好可共享的卡片和正文范围，再把独立项目交给可信的助手。支持工具的工作台可通过 MCP 提交修改，能读写文件的工作台也可以按项目说明交接。原对话能否继续使用，取决于工作台的授权和能力。

- 默认逐轮核对。只希望合规修改直接写入时，可开启「自动应用本次对话的修改」。一轮修改可以整批撤销。
- **只把协作目录交给可信程序。** 能写入目录的程序也能提交提案。切换世界、主动断开或满一小时后，须重新连接。用完请妥善保管或删除交换文件。
- 本地编辑、查证、地图、备份与恢复不依赖模型。外部工作台可能联网并消耗额度。打开助手菜单不会自动发送作品。

[查看协作步骤、版本要求与恢复办法](release/使用与恢复.md) · [使用边界与安全报告](SECURITY.md)

## 由创作者维护，与 AI 协作开发

我负责创作需求、操作体验和发布决定，AI 参与实现、排查和测试。最有用的建议，是告诉我你在写什么、卡在哪一步、怎样才算解决。请用虚构片段说明，真实作品留在你手里。

[报告普通故障](https://github.com/O2wuyanliuse/second-world-take/issues/new?template=bug.md)　·　[提出创作需求](https://github.com/O2wuyanliuse/second-world-take/issues/new?template=feature.md)　·　[贡献边界](CONTRIBUTING.md)

<details>
<summary><strong>开发、构建与接手维护</strong></summary>

在全新可写目录使用 Windows x64、PowerShell 7、.NET Framework 64 位编译器、系统 SQLite、WebView2 Runtime、Node 24 和 Edge。按[依赖与许可说明](release/开发与许可.md)准备离线依赖。仅在已审阅的干净环境中使用联网准备脚本。

```powershell
$env:NODE_PATH = (Resolve-Path 'deps/test/node_modules').Path
./check.ps1 -FirstUseTrial -Browser
./package.ps1 -FirstUseTrial -ReleaseFiles -Archive local.zip
Expand-Archive -LiteralPath dist/local.zip -DestinationPath build/unpacked
node tests/browser.mjs --packaged
```

[交接入口](AGENTS.md) · [维护手册](.github/maintainers/guide.md) · [功能与测试索引](docs/maintain.md) · [变更核对](.github/maintainers/review.md)

</details>

**许可状态**　SWT 自有代码、文字、美术和样例的正式授权尚未生效。第三方组件继续按[各自的许可与声明](release/开发与许可.md)处理。仓库仍处于私有审阅阶段。
