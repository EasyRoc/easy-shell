// electron-builder afterPack 钩子（v1.3.0 打包修复）：
// 无 Developer ID 证书时产物是 ad-hoc 签名，macOS Gatekeeper 会判「已损坏，无法打开」
// （Electron 官方 zip 本身 ad-hoc，复制进 app 后完整性校验必然失败）。
// 这里做条件性 ad-hoc 深重签：把「已损坏」降级为「无法验证开发者」，用户可在
// 系统设置→隐私与安全性→仍要打开（或 xattr -cr）放行。
// 配置了真证书（CSC_NAME/CSC_LINK 或 CI 环境跳过）时不做任何事，避免覆盖有效签名。
const { execSync } = require('child_process')
const path = require('path')

exports.default = async function afterPack(context) {
  // 注意用 electronPlatformName（被构建的目标平台）而非 process.platform，
  // 否则在 mac 上打 win/linux 包时也会误入此钩子
  if (context.electronPlatformName !== 'darwin') return
  // 有签名身份配置时交给 electron-builder 正常签名流程
  if (process.env.CSC_NAME || process.env.CSC_LINK || process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false') {
    if (process.env.CSC_NAME || process.env.CSC_LINK) return
  }
  const hasIdentity = (() => {
    try {
      const out = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' })
      return /Developer ID Application/.test(out)
    } catch {
      return false
    }
  })()
  if (hasIdentity) return
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  try {
    execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'pipe' })
    console.log(`  • afterPack: ad-hoc 深重签完成（无 Developer ID 证书，规避 Gatekeeper「已损坏」判定）: ${appPath}`)
  } catch (e) {
    console.warn(`  • afterPack: ad-hoc 重签失败（不影响打包产物）: ${e.message}`)
  }
}
