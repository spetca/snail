# Developing Snail

Snail ships desktop releases for **macOS Apple Silicon** and **Linux x64**. The release configuration is in [electron-builder.yml](../electron-builder.yml); GitHub Actions builds both platforms in [release.yml](../.github/workflows/release.yml).

## Install and run from a source checkout

Install **Node.js 24+**, npm and Git. On macOS, also install [Homebrew](https://brew.sh) and run `xcode-select --install` once to get the compiler.

```bash
git clone https://github.com/spetca/snail.git
cd snail
./install.sh --install-deps
npm start
```

`install.sh` installs system packages when `--install-deps` is supplied, runs `npm ci`, rebuilds native DSP for the installed Electron version, builds the app, and verifies a generated SigMF recording using Electron's Node runtime. It stops on any failure. It works from any working directory and can be rerun after fixing dependencies. The script uses Homebrew on macOS and apt on Debian/Ubuntu; apt may request your sudo password. It never runs npm as root.

If system packages are already installed, use `./install.sh` or `npm run setup`. **`npm install` / `npm ci` alone only installs JavaScript dependencies; it does not prepare the native reader.** Run `npm run dev` after setup for live development; `npm start` launches the built app.

### System dependencies

The build needs a C++17 compiler, CMake, pkg-config, FFTW3F, liquid-dsp, and nlohmann-json headers. For manual macOS setup:

```bash
brew install cmake pkg-config fftw liquid-dsp nlohmann-json
```

For manual Debian/Ubuntu setup (install Node.js 24+ separately if the distro provides an older version):

```bash
sudo apt-get update
sudo apt-get install -y build-essential git cmake pkg-config libfftw3-dev libliquid-dev nlohmann-json3-dev libgtk-3-0 libnss3 libasound2 libgbm1
```

On other Linux distributions, install equivalent development packages and Electron runtime libraries using the distribution package manager, then run `./install.sh`. Windows builds are not supported.

### Troubleshooting

- **Native addon unavailable / error opening a recording:** rerun `./install.sh` from your checkout and restart Snail. A successful install ends with a real native SigMF read check.
- **Missing FFTW, liquid-dsp, or JSON headers:** run `./install.sh --install-deps`, or install the development packages listed above. CMake reports the missing library/header.
- **Compiler unavailable on macOS:** complete `xcode-select --install` before rerunning setup.
- **Changed architecture, Node or Electron version:** rerun the installer; it rebuilds the addon from scratch for the current Electron runtime.
- **Download failures:** setup requires network access to npm and Electron's headers/releases. Correct proxy/network configuration and rerun; a partial installation is not reported as successful.
- **Linux display/runtime errors:** launch in a graphical desktop session with the Electron runtime libraries installed. The installer verifies native reading without requiring a display; it does not validate desktop display configuration.

## Checks

After setup, run `npm run verify`. It typechecks and builds the app, then runs the JavaScript, native DSP, Electron desktop and GPU suites. The desktop tests use a temporary profile and synthetic recordings. Install NumPy for Python 3 to include the dataset reader test.

Use `npm test`, `npm run test:native`, `npm run test:desktop` or `npm run test:gpu` for an individual suite. Rebuild the preload with `npm run build` after changing IPC.

To create larger development recordings, use the generators in `test/fixtures/` with the dependencies from `test/fixtures/requirements.txt`. Keep generated recordings out of commits.

## Packaging

Run `npm run dist` after verification. This builds local installers in `dist/` with publishing disabled. Package on the target platform. Linux packaging also requires `patchelf` and the Debian development packages for FFTW and liquid-dsp.

[The packaging hook](../packaging/bundle-dsp.cjs) copies the DSP libraries and license files, rewrites library references in the packaged copies and checks that they resolve inside the app. The app archive includes only runtime dependencies, build output, the icon and license.

On macOS, run `bash packaging/test-dmg.sh` to verify the image and icon, check native signatures and launch Snail from a read-only mount. On Linux, run the installed executable with `--smoke-test`. This opens a temporary profile and checks renderer sandboxing, the font, logo, WebGL, SigMF samples and FFT output.

## GPU checks and profiling

`npm run test:gpu` compares WebGL FFT power against native FFTW for random complex samples, verifies tone orientation/window scaling and silence, and checks CPU fallback when floating-point rendering is unavailable or computation fails. It requires a graphical desktop (a hidden test window is used).

```bash
# Also exercise the vendor-independent software driver.
SNAIL_GPU_SOFTWARE=1 npm run test:gpu
# Print warm GPU upload/FFT/output timings (disk and IPC excluded).
SNAIL_GPU_BENCHMARK=1 npm run test:gpu
# Linux without a display:
SNAIL_GPU_SOFTWARE=1 xvfb-run -a npm run test:gpu
```

GPU display uses WebGL2 `EXT_color_buffer_float`, RG32F intermediates, precomputed Hann/twiddle coefficients, and R16F power textures. A completion fence measures the optional GPU path without blocking `gl.finish()`. Backend selection includes sample-read IPC cost; no vendor name or theoretical core count is used to assume a GPU is faster. CPU FFT results are shared with compatible power-trace requests. CPU measurements and exports never use quantized display textures.

## README screenshots

After building the native addon and app:

```bash
npm run screenshots
```

[test/capture-readme.cjs](../test/capture-readme.cjs) runs the renderer and native DSP with a temporary profile and synthetic RF and QPSK recordings. It captures seven views under `pics/features/` and saves the full-resolution overview to `pics/snail.png`. It selects Ember, checks live palette changes in the FFT and IQ windows, and verifies that accepting labels leaves the original metadata intact. It never opens personal recordings.

The script uses actual FFT samples, detector results and review history. Renderer errors fail the capture, apart from Chromium's transient resize observer notification.

## App icons

The start screen and README use [snail.svg](../src/renderer/public/snail.svg). The Electron windows, development Dock icon and Linux packages use [snail.png](../snail.png). The macOS bundle uses [snail.icns](../resources/snail.icns). Both icons use the same artwork centered on a transparent square.

## Releases

[Desktop checks and installers](../.github/workflows/release.yml) runs the source checks on macOS and Linux for pushes and pull requests. Pushes to `develop` and manual runs on branches also test the installers without creating a release. The workflow audits the locked dependencies and stops on high or critical findings.

1. Update the version in `package.json` and `package-lock.json` together. Run `npm run verify`. Regenerate the README screenshots when the UI changes.
2. Check the `develop` run or run the workflow manually on the candidate branch. Check the Apple silicon DMG, x86-64 AppImage and amd64 Debian package. CI checks the macOS bundle signature and identifier, launches the mounted DMG and AppImage, and runs the Debian package after installation. A minimal Ubuntu container checks for missing libraries.
3. After merging, tag the verified commit with the exact package version prefixed by `v`. A tag such as `v1.2.3` requires both files to specify `1.2.3`.
4. The tag workflow repeats the checks and creates a **draft** with the three tested installers, generated notes and `SHA256SUMS`. Download the draft assets into one folder. Run `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum --check SHA256SUMS` on Linux.
5. Review the notes, version and installer results before publishing the draft. Include the signing and notarization status in the release notes.
