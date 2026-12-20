import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync,
  rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const stage = mkdtempSync('dist/.package-')
const folder = '轻页-' + version + '-Mac试用版'
const name = 'Qingye-' + version + '-macOS-universal.zip'
const archive = stage + '/' + name

try {
  const root = stage + '/' + folder
  mkdirSync(root)
  const info = readFileSync('docs/安装与使用.txt', 'utf8')
  if (!info.startsWith('轻页 ' + version + ' ')) throw Error('请先更新安装说明中的版本。')
  copyFileSync('docs/安装与使用.txt', root + '/安装与使用.txt')
  run('/usr/bin/ditto', '--norsrc', '--noextattr', 'dist/轻页.app', root + '/轻页.app')
  run('/usr/bin/ditto', '-c', '-k', '--norsrc', '--noextattr', '--keepParent', root, archive)

  // Verify the actual extracted archive before publishing its checksum.
  const restored = stage + '/verify/' + folder
  const app = restored + '/轻页.app'
  run('/usr/bin/ditto', '-x', '-k', archive, stage + '/verify')
  run('/usr/bin/diff', '-qr', root, restored)
  run('/usr/bin/diff', '-qr', 'dist/轻页.app', app)
  run('/usr/bin/lipo', app + '/Contents/MacOS/Qingye', '-verify_arch', 'arm64', 'x86_64')
  run('/usr/bin/codesign', '--verify', '--all-architectures', '--strict', '--deep', app)
  const hash = createHash('sha256').update(readFileSync(archive)).digest('hex')
  writeFileSync(stage + '/SHA256SUMS.txt', hash + '  ' + name + '\n')
  renameSync(archive, 'dist/' + name)
  renameSync(stage + '/SHA256SUMS.txt', 'dist/SHA256SUMS.txt')
  console.log('已验证 dist/' + name + '\nSHA-256  ' + hash)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
