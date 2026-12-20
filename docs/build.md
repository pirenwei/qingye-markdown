# 在 Mac 上构建轻页

需要安装 Xcode 命令行工具、Node.js 18 或更高版本和 npm。项目使用 AppKit、WebKit 和 Swift，编辑器使用 ProseMirror 与 markdown-it。构建时将脚本、样式和第三方许可打入应用，运行时无需 npm 或本地服务器。

## 获取源码并运行测试

```sh
git clone https://github.com/pirenwei/qingye-markdown.git
cd qingye-markdown
git checkout v0.1.0
npm ci --ignore-scripts
npm test
```

已有完整 npm 缓存时可以使用 `npm ci --offline --ignore-scripts`。测试覆盖中文编辑、格式回读、标题、表格、任务列表、代码块、元数据和未改动内容的保留。

## 编译、启动和打包

```sh
npm run build
open dist/轻页.app
```

`npm run package` 会重新构建应用，核对两个架构、签名和压缩包解压结果。输出为 `dist/Qingye-0.1.0-macOS-universal.zip` 和 `dist/SHA256SUMS.txt`。本地构建会使用临时签名，不会提交 Apple 公证或上传文件。重新构建的 ZIP 可能因时间戳等原因与发布附件的校验值不同。

## 验证下载文件

将发行页的 ZIP 和对应的 SHA256SUMS.txt 放到同一文件夹，进入该文件夹执行以下命令。

```sh
shasum -a 256 -c SHA256SUMS.txt
```

若校验失败，请停止安装。校验值只能用来核对下载文件的一致性，无法代替开发者身份验证。

## 原生编辑测试

在已登录的 macOS 桌面会话中，先完成构建，再运行以下命令。测试使用隐藏的 WebKit 窗口和内置示例，检查直接替换、加粗、修改标记、保存回执及正文回读。

```sh
swiftc -swift-version 5 tests/Smoke.swift -o dist/QingyeSmoke
dist/QingyeSmoke 'dist/轻页.app/Contents/Resources' dist/preview.png
```

© 2026 皮人伟。保留所有权利。
