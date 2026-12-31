import { metadataPaths } from './annotation-metadata'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { parseMetadata } from '../shared/sigmf'
import { FORMAT_EXTENSIONS, SAMPLE_BYTE_SIZES, type FileInfo, type SampleFormat, type OpenOptions } from '../shared/sample-formats'

/** Resolve a collection without concatenating unrelated recording sample clocks. */
export function resolveRecording(filePath: string, opts: OpenOptions = {}) {
  if (!filePath.endsWith('.sigmf-collection')) return { path: filePath }
  const doc = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  const collection = doc?.collection
  if (!collection || Object.keys(doc).length !== 1 || typeof collection['core:version'] !== 'string' || !Array.isArray(collection['core:streams'])) {
    throw new Error('Invalid SigMF collection')
  }
  const streams = collection['core:streams'].map((entry: any) => {
    const [name, hash] = Array.isArray(entry) ? entry : [entry?.name, entry?.hash]
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/]/.test(name) ||
        typeof hash !== 'string' || !/^[a-f\d]{128}$/i.test(hash) || (Array.isArray(entry) && entry.length !== 2)) {
      throw new Error('Invalid SigMF collection recording name or SHA512 hash')
    }
    return { name, hash }
  }) as { name: string; hash: string }[]
  const streamIndex = opts.streamIndex ?? 0
  if (!Number.isSafeInteger(streamIndex) || streamIndex < 0 || streamIndex >= streams.length) throw new Error('Collection stream index is out of range')
  const stream = streams[streamIndex]
  const metaPath = path.join(path.dirname(filePath), stream.name + '.sigmf-meta')
  const bytes = fs.readFileSync(metaPath)
  if (createHash('sha512').update(bytes).digest('hex') !== stream.hash.toLowerCase()) {
    throw new Error(`SigMF metadata hash mismatch for ${stream.name}`)
  }
  return { path: metaPath, collection: { path: filePath, streamIndex, streams } }
}

export function probeRecording(filePath: string) {
  const resolved = resolveRecording(filePath)
  const metaPath = /\.sigmf-(data|meta)$/.test(resolved.path) ? resolved.path.replace(/\.sigmf-(data|meta)$/, '.sigmf-meta') : ''
  const meta = metaPath && fs.existsSync(metaPath) ? parseMetadata(fs.readFileSync(metaPath, 'utf8')) : undefined
  const global = meta?.global ?? {}
  const datatype = global['core:datatype']
  const format = (datatype ? datatype.replace(/_(le|be)$/, '').replace('i', 's') : FORMAT_EXTENSIONS[path.extname(resolved.path)] ?? 'cf32') as SampleFormat
  if (!(format in SAMPLE_BYTE_SIZES)) throw new Error(`Unsupported SigMF datatype: ${datatype}`)
  const numChannels = global['core:num_channels'] ?? 1
  if (!Number.isSafeInteger(numChannels) || numChannels < 1) throw new Error('Invalid SigMF core:num_channels')
  const dataset = global['core:dataset']
  if (dataset !== undefined && (typeof dataset !== 'string' || !dataset || dataset === '.' || dataset === '..' || /[\\/]/.test(dataset))) {
    throw new Error('SigMF core:dataset must be a filename in the metadata directory')
  }
  const dataPath = dataset ? path.join(path.dirname(metaPath), dataset) : resolved.path.replace(/\.sigmf-meta$/, '.sigmf-data')
  const stat = fs.statSync(dataPath)
  return { totalSamples: Math.floor(stat.size / (SAMPLE_BYTE_SIZES[format] * numChannels)),
    sampleRate: global['core:sample_rate'] ?? 1000000, format, fileSize: stat.size,
    centerFrequency: meta?.captures?.[0]?.['core:frequency'], numChannels }
}

/** An export writes both files, even if the save dialog only displayed one of them. */
export function checkExportDestination(info: FileInfo, outputPath: string): void {
  const paths = metadataPaths(info.path)
  const sources = [info.dataPath ?? paths.data, paths.meta, info.alternateMetadataPath]
  for (const suffix of ['.sigmf-data', '.sigmf-meta']) {
    const target = fs.statSync(outputPath + suffix, { throwIfNoEntry: false })
    if (!target) continue
    for (const source of sources) {
      if (!source) continue
      const file = fs.statSync(source, { throwIfNoEntry: false })
      if (file && file.dev === target.dev && file.ino === target.ino) {
        throw new Error('Choose another export name to preserve the open recording and its metadata.')
      }
    }
  }
}

/** Bind metadata to the existing native mapping. Never follow another core:dataset here. */
export function withAlternateMetadata(original: FileInfo, selectedPath: string): FileInfo {
  if (!/\.sigmf-meta$/i.test(selectedPath)) throw new Error('Choose a .sigmf-meta file')
  const alternateMetadataPath = fs.realpathSync(selectedPath)
  const primary = metadataPaths(original.path).meta
  if (fs.existsSync(primary) && fs.realpathSync(primary) === alternateMetadataPath) return original
  if (!/\.sigmf-meta$/i.test(alternateMetadataPath) ||
      alternateMetadataPath === fs.realpathSync(original.dataPath ?? metadataPaths(original.path).data)) {
    throw new Error('Select a separate SigMF metadata file')
  }

  const sigmfMetaJson = fs.readFileSync(alternateMetadataPath, 'utf8')
  const meta = parseMetadata(sigmfMetaJson)
  const global = meta.global
  if (!global || typeof global !== 'object' || Array.isArray(global)) throw new Error('Missing SigMF global metadata')
  const originalType = original.sigmfMetaJson && parseMetadata(original.sigmfMetaJson).global?.['core:datatype']
  const datatype = originalType || original.format.replace('s', 'i') + (original.format.endsWith('8') ? '' : '_le')
  if (global['core:datatype'] !== datatype || (global['core:num_channels'] ?? 1) !== (original.numChannels ?? 1)) {
    throw new Error('SigMF datatype or channel count does not match the open recording')
  }
  const sampleRate = global['core:sample_rate'] ?? original.sampleRate
  const offset = global['core:offset'] ?? 0
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isSafeInteger(offset) || offset < 0 || global['core:trailing_bytes']) {
    throw new Error('Invalid SigMF sample rate, offset or trailing bytes')
  }
  const validStart = (start: number) => Number.isSafeInteger(start) && start >= offset && start - offset < original.totalSamples
  for (const capture of meta.captures ?? []) {
    if (!validStart(capture?.['core:sample_start']) || capture['core:header_bytes'] ||
        (capture['core:frequency'] != null && !Number.isFinite(capture['core:frequency']))) {
      throw new Error('Invalid SigMF capture for this recording')
    }
  }
  for (const annotation of meta.annotations ?? []) {
    const start = annotation?.['core:sample_start']
    const count = annotation?.['core:sample_count']
    if (!validStart(start) || (count != null && (!Number.isSafeInteger(count) || count < 0 || start - offset + count > original.totalSamples)) ||
        ['core:label', 'core:comment'].some(key => annotation[key] != null && typeof annotation[key] !== 'string') ||
        ['core:freq_lower_edge', 'core:freq_upper_edge'].some(key => annotation[key] != null && !Number.isFinite(annotation[key]))) {
      throw new Error('Invalid SigMF annotation or sample range outside this recording')
    }
  }
  return { ...original, alternateMetadataPath, sigmfMetaJson, sampleRate,
    centerFrequency: meta.captures?.[0]?.['core:frequency'] }
}
