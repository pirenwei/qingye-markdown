# 轻页 · Qingye

**在 Mac 上阅读 Markdown，看到需要修改的地方，点一下就能改。**

打开一份笔记、报告或 AI 生成的 `.md` 文件，直接编辑排版后的正文。选中文字就能换字体、调字号、加粗、改颜色或标重点。按 **⌘S** 保存到原文件。

[GitHub 下载 Mac 通用版 0.1.0](https://github.com/pirenwei/qingye-markdown/releases/download/v0.1.0/Qingye-0.1.0-macOS-universal.zip) · [Gitee 下载同一安装包](https://gitee.com/pirenwei/qingye-markdown/releases/download/v0.1.0/Qingye-0.1.0-macOS-universal.zip)

[GitHub 发行页](https://github.com/pirenwei/qingye-markdown/releases/tag/v0.1.0) · [Gitee 发行页](https://gitee.com/pirenwei/qingye-markdown/releases/tag/v0.1.0) · [使用指南](docs/guide.md) · [本地构建与校验](docs/build.md)

![轻页浅色界面，左侧是文档大纲，右侧是可以直接编辑的正文](docs/light.png)

## 安装与试用

适用于 **macOS 13 及以上**，同一个安装包包含 Apple 芯片和 Intel 两种架构。无需账号或额外运行环境。

1. 下载并解压 `Qingye-0.1.0-macOS-universal.zip`，把「轻页」拖入「应用程序」文件夹。
2. 打开轻页，在欢迎页点一句话直接改字。按 ⌘S 时可选择保存位置。
3. 按 ⌘O 打开自己的 Markdown，或在访达中右键点文件，选「打开方式 → 轻页」。

**首次打开请留意系统提示。** 此试用版使用本地签名，尚未取得 Apple Developer ID 签名和公证。macOS 可能拦截首次启动。请先核实来源和文件完整性，再参考 [Apple 的安全打开指南](https://support.apple.com/zh-cn/102445)。如果系统提示文件已损坏或包含恶意软件，请停止安装。

## 常用功能

| 你想做什么 | 在轻页里怎么做 |
| --- | --- |
| 改一个错字 | 在正文里点一下，直接输入。按 ⌘Z 可以撤销 |
| 给几句话做标记 | 选中文字，在顶部更改字体、字号、字色或高亮 |
| 浏览长报告 | 点左侧标题跳转，按 ⌘F 查找，右下角缩放只影响阅读 |
| 检查 Markdown 原文 | 点右上角「源码」，或按 ⇧⌘M 切换 |
| 保存副本 | 按 ⇧⌘S 另存为。磁盘文件被其他程序改动时，轻页会阻止直接覆盖 |

![选区调整为宋体、24 像素并叠加颜色和下划线](docs/format.png)

## 文档兼容性与隐私

- 可离线读写 UTF-8 文本，支持标题、引用、列表、任务框、表格、链接和代码块。编辑器不会自动上传文档，也不会自动下载网络图片。
- 局部字体、字号、颜色、高亮、下划线等样式用内嵌 HTML 表示。部分阅读器会过滤样式，未安装的字体会用本机可用字体替代。
- 浏览时不改原文件。编辑过的段落可能重新生成 Markdown 标记。含复杂 HTML、公式或自定义扩展时，建议先另存副本并用源码检查。
- 本版独立运行，不要求接入任何 AI 服务。打开 AI 生成的文件和打开普通 Markdown 的步骤相同。

[深色界面](docs/dark.png) · [快捷键和常见问题](docs/guide.md) · [版本记录](CHANGELOG.md) · [反馈问题](https://github.com/pirenwei/qingye-markdown/issues)

## 版权

© 2026 皮人伟。保留所有权利。

本仓库公开提供源码和试用版，供查看、构建和试用。详见[版权说明](COPYRIGHT.md)。第三方组件继续遵循[各自的许可](THIRD-PARTY-NOTICES.txt)。
