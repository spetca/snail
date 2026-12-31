// electron-builder afterPack hook. Work only on the packaged copies.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
const dsp = /^lib(?:fftw3f?|liquid)[.\-]/

function macDependencies(binary) {
  return run('otool', '-L', binary).split('\n').slice(1)
    .map(line => line.trim().split(' (compatibility')[0])
    .filter(lib => path.basename(lib) !== path.basename(binary) && !/^\/(usr\/lib|System\/Library)\//.test(lib))
}

function linuxDependencies(binary) {
  const output = run('ldd', binary)
  if (output.includes('not found')) throw new Error(output)
  return output.split('\n').flatMap(line => {
    const match = line.match(/^\s*(\S+) => (\/\S+)/)
    return match && dsp.test(match[1]) ? [{ name: match[1], source: match[2] }] : []
  })
}

module.exports = async ({ appOutDir, electronPlatformName, packager }) => {
  const mac = electronPlatformName === 'darwin'
  if (!mac) {
    const launcher = path.join(appOutDir, 'AppRun')
    fs.copyFileSync(path.join(__dirname, 'AppRun'), launcher)
    fs.chmodSync(launcher, 0o755)
  }
  const dir = mac
    ? path.join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents/Resources/native')
    : path.join(appOutDir, 'resources/native')
  const addon = path.join(dir, 'snail_native.node')
  const pending = [addon]
  const copied = new Set()

  for (const binary of pending) {
    const dependencies = mac
      ? macDependencies(binary).map(source => ({ name: path.basename(source), source }))
      : linuxDependencies(binary)
    for (const { name, source } of dependencies) {
      if (!dsp.test(name) || !path.isAbsolute(source)) throw new Error('Unexpected DSP dependency: ' + source)
      if (!copied.has(name)) {
        const target = path.join(dir, name)
        fs.copyFileSync(source, target)
        fs.chmodSync(target, 0o755)
        pending.push(target)
        copied.add(name)
        const liquid = name.startsWith('libliquid')
        const license = mac
          ? path.resolve(path.dirname(source), '..', liquid ? 'LICENSE' : 'COPYING')
          : '/usr/share/doc/' + (liquid ? 'libliquid-dev' : 'libfftw3-dev') + '/copyright'
        fs.copyFileSync(license, path.join(dir, liquid ? 'liquid-dsp-LICENSE' : 'fftw-LICENSE'))
      }
      if (mac) run('install_name_tool', '-change', source, '@loader_path/' + name, binary)
    }
    if (mac) {
      run('install_name_tool', '-id', '@loader_path/' + path.basename(binary), binary)
      run('codesign', '--force', '--sign', '-', binary)
    } else {
      run('patchelf', '--set-rpath', '$ORIGIN', binary)
    }
  }

  for (const binary of pending) {
    if (mac) {
      for (const dep of macDependencies(binary)) {
        if (!dep.startsWith('@loader_path/') || !copied.has(path.basename(dep))) throw new Error('External DSP dependency: ' + dep)
      }
    } else {
      for (const { source } of linuxDependencies(binary)) {
        if (fs.realpathSync(path.dirname(source)) !== fs.realpathSync(dir)) throw new Error('External DSP dependency: ' + source)
      }
    }
  }
  console.log('Verified packaged DSP libraries', [...copied])
}
