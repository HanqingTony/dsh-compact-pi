# DCP 版本支持策略

[English](support.md)

## 版本号

从下一次发布起，DCP 使用 `<DSH 基础版本>-b<DCP 构建号>`，Git 标签前加 `v`。同一基础版本内，每次发布才递增构建号，不再追加上游版本后缀。已发布的版本和标签保持不变。例如，若下一次发布仍属于 0.3.0 系列，版本号就是 `0.3.0-b2`，Git 标签为 `v0.3.0-b2`。

如果上游压缩引擎没有实质变化，兼容性验证通过后只记录结果，无需新增引擎、递增构建号或专门发版。发布说明和引擎清单保留准确的 DSH 版本，用户可通过 `/dcp-status` 查看实际运行的引擎。

## 三条独立的支持规则

| 范围 | 支持规则 |
| --- | --- |
| Pi 宿主 | 每个 DCP 版本只维护发布时最新、已验证的 Pi 正式版。验证覆盖 Linux 和原生 Windows，下一版 Pi 通过测试后再更新支持声明。 |
| DSH 压缩引擎 | 默认跟随 DCP 内置的最新已验证引擎，指定旧引擎保留为稳定选项。每代引擎都使用对应的 Cordis 服务和原样复制的上游源码。 |
| 会话迁移 | 按 DSH 版本、迁移方向和存储后端单独验证。当前所选压缩引擎与迁移支持范围无关。会话格式号相同，仍需验证具体记录的兼容性。 |

DCP 0.4.0-b1 支持 **Pi 1.12.0**。内置引擎为 **DSH 0.4.0-rc.1**（默认）、**0.4.0-alpha.1**、**0.3.0-rc.1**、**0.2.3-alpha.4** 和 **0.2.3-alpha.2**。用 `/dcp-setting engine` 跟随 `latest` 或固定版本。工作区设置优先于用户级设置。引擎切换从下一次压缩生效，旧检查点和已提交的 DCP 日志仍按 Pi 会话记录恢复。

DCP 0.4.0-b1 中，`latest` 和 `0.4.0-rc.1` 是两个独立选项。以后 DCP 更新默认引擎时，只有 `latest` 会跟进。指定版本的用户继续使用原版本。工作区显式选择 `latest` 也会覆盖全局固定版本。

## 已验证的上游版本

### 2027-01-02 · DSH 0.4.1-alpha.2

- [Alpha 2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2) 沿用 Alpha 1 的压缩实现和摘要提示词，15 项行为对照全部一致。与 RC1 相比，仍有下文记录的两条提示词差异。
- Linux 上通过 392 项上游压缩测试和 128 项临时接入 DCP 的测试。与 RC1、Alpha 1 双向恢复、续写和再次压缩均通过。另用新增的写入前检查分别模拟拒绝写入摘要和检查点消息，两次均能读到原上下文，并在 RC1 中重新压缩。
- [Linux 和 Windows 检查](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/53241075510)均通过 Pi 1.12.0 的 158 项回归测试及压缩恢复测试。Alpha 2 的 JSONL 后端能列出、读取和续写面向 RC1 导出的带图会话，明文和 Zstandard 往返均通过。Windows CI 因 npm 版本查询失败未完整通过，另在原生 Windows 上补测版本查询、安装和命令加载，均正常。默认引擎和直接导出清单保持不变。

### 2026-12-30 · DSH 0.4.0-rc.2 与 0.4.1-alpha.1

- [RC2](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/52645231569) 和 [Alpha 1](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/52645248146) 两轮检查中，Pi 1.12.0 在 Linux 和 Windows 上均通过 158 项回归测试及压缩恢复测试。两次 Windows 任务都因查询 npm 版本失败而标记为 `INCOMPLETE`。在另一台原生 Windows 设备上补测，版本查询、npm 安装、5 个 DCP 命令的注册及 `/dcp-status` 输出均正常。
- npm 的 `latest` 和 `next` 均指向 [0.4.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.2)。对照 DCP 0.4.0-b1 内置的 RC1 快照，209 个非 `package.json` 文件逐字节一致。15 项行为对照全部一致，保留 RC1 引擎。
- [0.4.1-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) 删除了原生摘要指令中禁止调用工具和合并旧检查点事实的两条要求。15 项对照中有 10 项请求文本不同。仅在比较时去除这两条指令后，15 项均一致。另测发现，临近窗口上限时，原生指令长度会影响摘要输出预算和进入摘要的历史。即使使用 `override`，上游也会先估算原生指令的长度。
- Linux 上两个候选版本各通过上游压缩测试 392 项、临时接入 DCP 的测试 128 项，以及与 RC1 双向恢复、续写和再次压缩的测试。Alpha 的 Cordis 仍兼容 `ctx.plugin`，但已将它标为弃用，推荐改用 `ctx.use`。
- 两版官方 JSONL 后端均能列出、读取和续写以 RC1 为目标导出的带图会话，明文和 Zstandard 的原样导回、续写后导回均通过。两版均未加入直接导出清单。使用合成会话和模拟模型，未测真实摘要质量或桌面端界面。

### 2026-12-27 · DCP 0.4.0-b1 接入 DSH 0.4.0-rc.1

- DCP 0.4.0-b1 已将 `latest` 指向 0.4.0-rc.1，保留 Alpha 1 和所有更早的固定版本。236 个快照文件已对照上游标签逐字节核验。小窗口仅调整未显式指定的默认预算，同模型摘要沿用 Pi 支持的当前推理档位。
- 0.4.0-rc.1 已加入直接迁移目标。Linux 和原生 Windows 均已使用官方后端验证明文、Zstandard、图片、历史读取、续写及导回。Alpha 3 仍不在直接迁移清单中。
- Linux 和原生 Windows 分别在 Pi 1.10.0 与 1.12.0 上通过全部 158 项测试。两端都通过了 Pi 1.12.0 的自动与手动压缩、图片和历史恢复测试。五个引擎间的 20 种切换均覆盖原生检查点和仅保留 DCP 日志的会话。使用合成会话和模拟模型，未实测供应商缓存命中率或桌面端界面。

### 2026-12-27 · 接入前对照 DSH 0.4.0-rc.1 与 0.4.0-alpha.3

- [RC1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) 与 [Alpha 3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.3) 的压缩源码一致。相比内置的 Alpha 1，默认触发比例从 80% 提高到 90%，预留空间从 65,536 降至 32,768 tokens，计算触发点时也不再扣除单次输出预算。自动压缩跳过工具结果预裁剪，溢出恢复仍可裁剪。
- RC1 上游压缩、图片省略和工具结果裁剪测试通过 364 项。两个候选版本与 Alpha 1 的 15 项对照各有 12 项一致。小窗口样本按新规则调低最低摘要预算后，各有 14 项一致，剩余差异是自动压缩是否先裁剪。新旧引擎双向恢复、续写、再次压缩及回读均通过，覆盖默认引用和关闭近期对话引用两种配置。
- 两个候选版本的 JSONL 后端均能列出、读取和续写按 0.3.0-rc.1 目标导出的带图会话。明文与 Zstandard 的原样导回和续写后导回均通过。当时使用原有的直接导出目标清单。
- 仅在 Linux 临时副本中接入候选引擎。Pi 1.12.0 上的 15 项对照均通过，另测发现 Pi 适配层尚未转发同模型摘要请求的推理档位。未测试真实模型的缓存命中率、原生 Windows 或桌面端。本次对照以 Alpha 1 为基准。

### 2026-12-27 · Pi 1.12.0

- [Pi 1.12.0](https://github.com/earendil-works/pi/releases/tag/v1.12.0) 与 1.11.0 的 npm 包中，所查的 16 个会话、消息转换、压缩和扩展运行文件逐字节一致。Linux 上，DCP 开发版在 Pi 1.10.0 和 1.12.0 各通过 130 项回归测试。
- 已发布的 DCP 0.3.0-b1-rc1（RC1 引擎）和开发版（Alpha 1 引擎）均通过从 1.11.0 直接升级到 1.12.0 的测试。自动和手动压缩后，原生检查点与仅含 DCP 日志的会话均能恢复摘要和图片，并继续接收新输入。
- 通过 `pi install npm:dsh-compact-pi@latest` 新装成功。Pi 和 DCP 在同一 npm 项目中作为直接依赖安装时仍因 Pi 版本固定为 1.10.0 而出现 `ERESOLVE`。本轮使用合成会话和模拟模型，未验证原生 Windows，正式支持声明保持不变。

### 2026-12-25 · DSH 0.3.0-rc.5 与 0.4.0-alpha.1

- Linux 上分别检查了 npm 的 `latest`（RC4）、`next`（[RC5](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.5)）和 `alpha`（[0.4.0-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.1)）。三版 JSONL 后端都能列出、读取、续写按 RC1 目标导出的带图会话，原样导回和续写后导回 Pi 均通过，覆盖明文与 Zstandard。Pi 1.10.0 和 1.11.0 各通过 103 项回归测试。上次记录的 npm 同项目依赖冲突仍在。
- RC5 的压缩源码与内置 RC1 一致，15 项对照全部通过。0.4.0-alpha.1 默认在检查点中引用近期对话，并调整摘要请求的大小和溢出重试。用新版 `agent/request-finish` 事件驱动上游参考引擎后，15 项中仍有 8 项与 RC1 行为不同。开发版已为新引擎单独接入溢出恢复与图片省略事件。
- RC1 和 Alpha 1 的合成 V4 文本检查点在两个方向上均通过恢复、续写、再次压缩和回读测试。开发版加入 Alpha 1 引擎，直接迁移目标清单保持不变。本轮未覆盖原生 Windows、桌面端或真实模型。
- 完成适配后，Linux 开发版在 Pi 1.10.0 和 1.11.0 上各通过 130 项测试。与 Alpha 1 原版的 15 项对照全部通过。四个引擎间的 12 种切换均通过原生检查点和仅保留 DCP 日志的恢复测试。两版 Pi 均可用 RC1 重开 Alpha 1 整段压缩的会话，两种记录形式均通过离线 DSH 往返迁移。

### 2026-12-24 · Pi 1.11.0 与 DSH 0.3.0-rc.4

- Linux 上，Pi 1.10.0 和 1.11.0 各通过 103 项测试。从 1.10.0 升级到 1.11.0 后，原生检查点和仅有 DCP 日志的会话均能恢复摘要和图片。离线迁移所用的消息和投影代码哈希一致。[原有 Ubuntu 与 Windows 流程](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/51457203135)也通过了 1.11.0 的压缩、重开和旧会话恢复测试。新增的完整流程本次仅在 Linux 运行。
- Pi 1.11.0 可以通过 `pi install npm:dsh-compact-pi@0.3.0-b1-rc1` 安装插件。若将 Pi 和 DCP 作为同一 npm 项目的直接依赖，当前可选 peer 依赖固定为 1.10.0，npm 依赖解析会报 `ERESOLVE`。正式支持声明仍为 1.10.0。
- DSH CLI 的 npm `latest` 为 RC4。RC1 导出的带图会话已在 RC4 的明文和 Zstandard JSONL 后端通过列表、历史读取、续写和导回 Pi 验证。会话投影与缓存模块的两处源码差异均为注释。RC4 仍不可选作引擎或直接迁移目标。

### 2026-12-15 · Pi 1.10.0 与 DSH 0.3.0-rc.2

2026-12-15，DCP `0.3.0-b1-rc1` 在 Linux 和原生 Windows 上分别通过以下验证。

- **Pi 1.10.0**：两端各通过 99 项回归测试。另行验证了隔离安装、带图会话自动和手动压缩，以及从 Pi 1.5.2 恢复原生检查点和仅含 DCP 日志的会话。
- **[DSH 0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2)**：两端各通过 15 项对照测试。RC2 上游引擎与 DCP 内置 RC1 在所测场景中的压缩行为一致。
- **双向迁移**：RC2 的 JSONL 后端能列出并打开按 RC1 目标导出的带图会话。原样导回 Pi 和在 RC2 续写后导回均通过，覆盖明文和 Zstandard 两种编码。

**支持边界**　DCP 默认引擎仍为 RC1。当前版本无法选择 RC2 引擎，迁移向导也会在写入前拒绝指定 RC2 为目标。测试使用合成会话与模拟模型，未评估真实模型的摘要质量或桌面端界面。

## DSH 迁移支持列表

| DSH 后端版本 | Pi → DSH 直接导入 | DSH → Pi 导入 |
| --- | --- | --- |
| 0.2.2-rc.1 | V4 JSONL | 含受支持记录的 V4 JSONL |
| 0.2.2-rc.5 | V4 JSONL | 含受支持记录的 V4 JSONL |
| 0.2.3-alpha.2 | V4 JSONL | 含受支持记录的 V4 JSONL |
| 0.2.3-alpha.4 | V4 JSONL | 含受支持记录的 V4 JSONL |
| 0.3.0-rc.1 | V4 JSONL | 含受支持记录的 V4 JSONL |
| 0.4.0-rc.1 | V4 JSONL | 含受支持记录的 V4 JSONL |

列表覆盖纯文本和 Zstandard JSONL。DSH SQLite 和远程存储不在列表内。原样导回 Pi 归档可以恢复原始 Pi 条目。在 DSH 中续聊过的导出，以及原生 DSH 会话，会按当前活动上下文导入为线性 Pi 会话。迁移向导在写入前展示确切目标，并说明已知的上下文保留差异。关键数据无法安全转换时，停止写入并保留原会话。

## 扩展支持前的验证

每次上游发布后，在完整的 Git 仓库中运行 `npm run compat`，查看 `.compat/` 下生成的报告。只检查 Pi 时可用 `npm run compat -- --pi-only`。详见[版本更新检查流程](testing.md#check-an-upstream-update)。

- 在候选 Pi 上测试自动和手动图片压缩、检查点和日志回放，以及目标工作区的会话查找。
- 在同一会话上分别测试旧引擎切到新引擎、新引擎切到旧引擎，确认旧检查点能继续读取，新检查点记录所选引擎。
- 在实际 DSH 后端验证两个迁移方向，确认导入历史可列出、可打开。覆盖原样往返、续聊后导回和图片附件。
- 上游服务接口变化时调整 Cordis 宿主适配层。持久记录变化时调整迁移适配层。上游压缩源码保持逐字节一致。

[使用说明](help.md) · [测试命令](testing.md) · [上游快照](upstream-update.md)
