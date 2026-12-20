import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
if (process.platform !== 'darwin') throw Error('请在安装了 Xcode 命令行工具的 Mac 上构建。')

const read = p => readFileSync(p, 'utf8')
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
const plist = key => execFileSync('/usr/bin/plutil',
  ['-extract', key, 'raw', 'src/Info.plist'], { encoding: 'utf8' }).trim()

const version = JSON.parse(read('package.json')).version
if (version !== plist('CFBundleShortVersionString')) throw Error('应用与 package.json 的版本号不一致。')

// Always build in a new directory so stale files cannot enter a release.
mkdirSync('dist', { recursive: true })
const stage = mkdtempSync('dist/.build-')
const app = stage + '/轻页.app'
const resources = app + '/Contents/Resources'
const binary = app + '/Contents/MacOS/' + plist('CFBundleExecutable')

function collectNotices(metafile) {
  // Walk up from each bundled source to its npm package, including scoped packages.
  const roots = new Set()
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.startsWith('node_modules/')) continue
    const parts = input.split('/')
    const start = parts.lastIndexOf('node_modules') + 1
    const count = parts[start].startsWith('@') ? 2 : 1
    roots.add(parts.slice(0, start + count).join('/'))
  }
  if (!roots.size) throw Error('打包结果缺少第三方依赖信息。')
  return [...roots].sort().map(dir => {
    const pkg = JSON.parse(read(dir + '/package.json'))
    const license = readdirSync(dir).find(f => /^licen[cs]e/i.test(f))
    if (!license) throw Error('缺少许可证文件：' + dir)
    return [pkg.name + ' ' + pkg.version, pkg.license, read(dir + '/' + license).trimEnd()].join('\n')
  }).join('\n\n\n') + '\n'
}

try {
  mkdirSync(resources, { recursive: true })
  mkdirSync(app + '/Contents/MacOS', { recursive: true })
  for (const file of ['index.html', 'welcome.md', 'AppIcon.icns']) {
    copyFileSync('src/' + file, resources + '/' + file)
  }
  copyFileSync('src/Info.plist', app + '/Contents/Info.plist')
  const result = await build({
    entryPoints: ['src/editor.js'], outfile: resources + '/editor.js',
    bundle: true, target: 'safari16', minify: true, metafile: true,
    legalComments: 'inline', define: { WELCOME_TEXT: JSON.stringify(read('src/welcome.md')) }
  })
  const notices = collectNotices(result.metafile)
  writeFileSync('THIRD-PARTY-NOTICES.txt', notices)
  writeFileSync(resources + '/THIRD-PARTY-NOTICES.txt', notices)

  const slices = ['arm64', 'x86_64'].map(arch => {
    const output = stage + '/Qingye-' + arch
    run('/usr/bin/swiftc', '-swift-version', '5', '-O',
      '-target', arch + '-apple-macosx' + plist('LSMinimumSystemVersion'),
      '-module-cache-path', resolve('dist/.module-cache'),
      '-file-prefix-map', process.cwd() + '=.', 'src/main.swift', '-o', output)
    return output
  })
  run('/usr/bin/lipo', '-create', ...slices, '-output', binary)
  run('/usr/bin/lipo', binary, '-verify_arch', 'arm64', 'x86_64')
  run('/usr/bin/codesign', '--force', '--options', 'runtime', '--sign', '-',
    '--identifier', plist('CFBundleIdentifier'), app)
  run('/usr/bin/codesign', '--verify', '--all-architectures', '--strict', '--deep', app)
  if (existsSync('dist/轻页.app')) renameSync('dist/轻页.app', stage + '/previous.app')
  renameSync(app, 'dist/轻页.app')
  console.log('已构建 dist/轻页.app（通用版，本地签名）')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
