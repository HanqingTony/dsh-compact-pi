# dsh-compact-pi (DCP)

[English](README.md)

DCP 是一个 Pi 插件，把 DeepSeek Harness（DSH）的上下文压缩带到 Pi，并支持在两者之间迁移会话。

## 安装

```bash
pi install npm:dsh-compact-pi@latest
```

在 Pi 中运行 `/reload`，再用 `/dcp-status` 查看当前加载的插件和配置。安装要求和其他安装方式见 [Pi 插件目录](https://pi.dev/packages/dsh-compact-pi) 和[使用文档](docs/help.md)。

## 核心功能

- **真实的 Cordis 宿主。** 原样运行 DSH 上游插件，保留 Cordis 的依赖注入和生命周期。DSH 负责自动与手动压缩、Token 计量、工具结果裁剪、图片省略和上下文溢出恢复。会话文件和分支仍由 Pi 管理。 [兼容范围](docs/compatibility.md) · [上游源码维护](docs/upstream-update.md)
- **DSH ↔ Pi 双向会话迁移。** 迁移向导让你选择会话、确认目标位置，再写入。导出时，DSH 获得 Pi 当前分支的压缩后上下文，导出文件同时归档原始 Pi 条目。原样导回时，可以恢复分支树和元数据。 [迁移指南](docs/help.md#move-a-session-between-pi-and-dsh)
- **完整替换摘要提示词，保留请求上下文。** 支持原生 `native`、覆盖 `override` 和追加 `append`。覆盖模式只替换发给摘要模型的摘要指令，保留会话系统提示词、重放的历史消息、工具定义和检查点封装。用 `/dcp-summary-model` 可单独选择摘要模型。 [提示词配置](docs/help.md#custom-compaction-prompt)
- **支持图片与压缩诊断。** 用户发送的图片和工具截图可以随历史进入摘要请求。用 `Ctrl+O` 展开压缩卡片，即可查看压缩引擎、触发原因、摘要模型、Token 估算以及摘要、裁剪和图片省略的情况。 [使用与排查](docs/help.md#compaction-and-model-selection)

## Pi 常用命令

| 命令 | 用途 |
| --- | --- |
| `/dcp-compact` | 手动执行 DSH 压缩。 |
| `/dcp-status` | 查看当前压缩引擎、配置和上下文估算。 |
| `/dcp-summary-model` | 选择生成摘要的模型。 |
| `/skill:dcp-migrate-to-dsh` | 导出 Pi 会话，或将它导入指定的 DSH 后端。 |
| `/skill:dcp-import-from-dsh` | 选择本地 DSH 会话，导入已确认的 Pi 工作目录。 |

脚本入口可用 `dcp-session migrate --help`（Pi → DSH）和 `dcp-session import-dsh --help`（DSH → Pi）查看。

## 项目文档

[使用文档](docs/help.md) · [测试](docs/testing.md) · [发布流程](docs/publishing.md) · [更新记录](CHANGELOG.md)

[MIT 许可证](LICENSE) · [第三方声明](vendor/THIRD-PARTY-NOTICES)
