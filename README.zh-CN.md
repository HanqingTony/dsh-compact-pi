# dsh-compact-pi (DCP)

[English](README.md)

DCP 是一个 Pi 插件，它将 DeepSeek Harness（DSH）的上下文压缩能力引入 Pi，并支持在两者之间双向迁移会话。

我测试过多种上下文压缩方案，对于 DeepSeek 模型而言，DSH 自身的压缩效果始终是最好的。DSH 的压缩逻辑经过精心设计，比 Pi 生态中现有的多数上下文压缩插件更加科学合理（参见 [DSH 上下文系统](https://deepseekdocs.com/en/docs/learn/core/context) 和 [DeepSeek Harness 怎么做上下文压缩](https://www.bytenote.net/article/deepseek-harness-compaction-subsystem)）。同时，这套压缩机制对其他模型的效果也相当出色。

DCP 支持 Pi 1.12.0，默认使用 DSH 0.4.0-rc.1。各版本的支持范围和实测结果见[兼容性记录](docs/support.zh-CN.md#已验证的上游版本)。在完整克隆的仓库中运行 [`npm run compat`](docs/testing.md#check-an-upstream-update)，即可在临时环境中检查新版 Pi 和 DSH。

## 安装

```bash
pi install npm:dsh-compact-pi@latest
```

安装完成后，在 Pi 中执行 `/reload`，然后使用 `/dcp-status` 查看当前加载的插件及配置。

安装要求及其他安装方式请参考 [Pi 插件目录](https://pi.dev/packages/dsh-compact-pi) 和 [使用文档](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/help.md)。

## 核心功能

### 真实的 Cordis 宿主

插件原样运行 DSH 上游插件，完整保留 Cordis 的依赖注入与生命周期。DSH 插件负责自动/手动压缩、Token 计量、工具结果裁剪、图片省略以及上下文溢出恢复；会话文件与分支管理仍由 Pi 负责。

[兼容范围](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/compatibility.md) · [上游源码维护](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/upstream-update.md)

用 `/dcp-setting engine` 选择压缩引擎。选择 `latest` 会随 DCP 更新自动跟进，选择具体版本则固定使用该版本。两个 0.4 系列引擎都可以在摘要后附上最近的对话和工具调用记录。0.4.0-rc.1 默认更晚触发自动压缩，触发后直接生成摘要，跳过预先裁剪工具结果的步骤。用 `/dcp-history` 查看历次摘要，或在命令后加关键词，查找当前分支压缩前的原文。

### DSH ↔ Pi 双向会话迁移

提供完整的迁移向导 skill 工具，通过自然会话激活迁移向导。在向导中选择会话并确认目标位置后，即可完成写入。导出时，DSH 会获取 Pi 当前分支的压缩后上下文，同时归档原始 Pi 条目；原样导回时可完整恢复分支树与元数据。

[迁移指南](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/help.md#move-a-session-between-pi-and-dsh)

### 完整替换摘要提示词，同时保留请求上下文

可在配置文件中自定义摘要提示词，支持 `native`（原生）、`override`（覆盖）和 `append`（追加）三种模式。覆盖模式仅替换发给摘要模型的摘要指令，会话系统提示词、重放的历史消息、工具定义以及检查点封装均保持不变。可通过 `/dcp-summary-model` 单独指定摘要模型。

[提示词配置](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/help.md#custom-compaction-prompt)

### 支持图片与压缩诊断

用户发送的图片以及工具截图均可随历史进入摘要请求。按 `Ctrl+O` 展开压缩卡片，即可查看压缩引擎、触发原因、摘要模型、Token 估算，以及摘要、裁剪和图片省略的详细情况。

[使用与排查](https://github.com/HanqingTony/dsh-compact-pi/blob/main/docs/help.md#compaction-and-model-selection)
