# <img src="src/renderer/public/snail.svg" width="60" alt=""> Snail

[Download for macOS and Linux](https://github.com/spetca/snail/releases) · [Development](docs/development.md) · [Roadmap](docs/rfml-roadmap.md)

**Snail is a desktop app for exploring IQ recordings, labeling transmissions in [SigMF](https://sigmf.org/), and exporting datasets for machine learning.**

[![Snail measuring a 95 ms burst above a series of chirps, with the IQ trace below](pics/features/overview.jpg)](pics/snail.png)

## Snail Quick Start

1. Drop a SigMF recording or raw IQ file into Snail. Check the sample rate, then choose **Fit All**.
2. Enable cursors and drag around a signal to measure its duration and bandwidth.
3. Choose **Annotate** to label the selection, or **Detect & label** to find more transmissions.

## Install Snail

[Download Snail for macOS or Linux](https://github.com/spetca/snail/releases/latest) · [SHA256 checksums](https://github.com/spetca/snail/releases/latest/download/SHA256SUMS)

Snail requires WebGL 2. Download `SHA256SUMS` alongside the installer and compare its entry with the checksum of your download.

### macOS

On Apple silicon, check the DMG with `shasum -a 256 Snail-*.dmg`. Open the disk image and drag Snail into Applications. The build uses an ad hoc signature. Apple hasn’t verified the publisher or notarized the app.

### Linux

On x86-64 Debian or Ubuntu, check the download with `sha256sum Snail-*.deb`, then run `sudo apt install ./Snail-0.6.0-linux-amd64.deb`. Launch `snail` as your usual user.

For the AppImage, check it with `sha256sum Snail-*.AppImage`, make it executable and run it. It needs FUSE and unprivileged user namespaces. Use the Debian package if your system restricts these.

<details>
<summary>Build from source</summary>

Install Node.js 24 or newer and Git. On macOS, install Homebrew and the Xcode command line tools first.

```sh
git clone https://github.com/spetca/snail.git
cd snail
./install.sh --install-deps
npm start
```

The installer builds the native DSP addon and the app. See the [development guide](docs/development.md) for dependencies, tests and troubleshooting.

</details>

## Mini docs

<details>
<summary>Open a recording with someone else’s annotations</summary>

Open the recording first. Choose **Open Metadata** and select the other `.sigmf-meta` file. Its name and folder can differ. The sample format and channel count must match the open recording.

Snail keeps using the same IQ data. New annotations and accepted labels go to the file shown in the title bar. Choose **Use original** to switch back. Reopening the recording also restores its original metadata.

![The same recording with labels from reviewed.sigmf-meta and the Use original button](pics/features/metadata.jpg)

</details>

<details>
<summary>Change spectrogram colors</summary>

Open **Settings → Spectrogram colors** or click the color strip above the power sliders. Snail updates the spectrogram, FFT and IQ plots immediately and saves the palette locally in `settings.json`.

![The Ember spectrogram and six palette previews in Settings](pics/features/settings.jpg)

</details>

<details>
<summary>Measure a spectrum</summary>

Select a time range and choose **FFT** under **Cursors**. Snail enables the cursors for you if they’re off. Enable **Measurement Cursors** to compare peak frequencies and power levels.

![FFT of the selected burst with frequency and power cursors](pics/features/fft.jpg)

</details>

<details>
<summary>Inspect a constellation</summary>

Choose **IQ** under **Cursors**. Brighter points mark denser clusters. Adjust the frequency offset and decimation, or switch to **OFDM** to examine one FFT bin.

![Four clusters in a synthetic QPSK recording](pics/features/constellation.jpg)

</details>

<details>
<summary>Find and label transmissions</summary>

Open the full recording and choose **Detect & label**. Pick a scan range, adjust the power threshold and choose **Find transmissions**. Filter by pulse width or bandwidth to narrow the queue.

Select a candidate, check its bounds, enter a label and choose **Accept label**. Pending proposals stay in a local review queue separate from the SigMF annotations.

![Detected bursts, chirps and tones outlined in orange](pics/features/detection.jpg)

</details>

<details>
<summary>Export reviewed signals</summary>

In **Detect & label**, choose **Export accepted dataset**. Save a manifest alone or include IQ clips, optionally tuned and filtered to each signal’s band. The [dataset guide](docs/dataset-export.md) covers source alignment, checksums and Python examples.

![Accepted events and dataset export controls](pics/features/dataset.jpg)

</details>

<details>
<summary>Supported recordings</summary>

Snail opens SigMF metadata and data pairs, interleaved channels and `.sigmf-collection` files. Use the stream and channel selectors to inspect one channel at a time.

Raw sample formats include `cf32`, `cf64`, `cs32`, `cs16`, `cs8`, `cu8`, `rf32`, `rf64`, `rs16`, `rs8` and `ru8`.

</details>

Screenshots use [reproducible synthetic recordings](docs/development.md#readme-screenshots). Inspired by [inspectrum](https://github.com/miek/inspectrum). [GPLv3](LICENSE).
