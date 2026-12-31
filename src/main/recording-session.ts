import { withAlternateMetadata } from './sigmf-files'
import type { FileInfo } from '../shared/sample-formats'

/** Owns IPC recording identity; native workers separately retain their source mapping. */
export class RecordingSession {
  private generation = 0
  current: FileInfo | null = null
  private original: FileInfo | null = null

  open(openSource: () => Omit<FileInfo, 'recordingId'>, changingChannel = false): FileInfo {
    const info = openSource() // Failure leaves the previous source/session usable.
    const active = this.current
    this.original = { ...info, recordingId: String(++this.generation) }
    this.current = changingChannel && active?.alternateMetadataPath && active.path === info.path
      ? { ...this.original, alternateMetadataPath: active.alternateMetadataPath, sigmfMetaJson: active.sigmfMetaJson,
          sampleRate: active.sampleRate, centerFrequency: active.centerFrequency }
      : this.original
    return this.current
  }

  selectMetadata(id: string, path: string | null): FileInfo {
    this.assertCurrent(id)
    const base = this.original!
    const selected = path ? withAlternateMetadata(base, path) : base
    // Invalidate pending work and stale writes only after the new metadata has passed validation.
    this.current = { ...selected, recordingId: String(++this.generation) }
    if (!selected.alternateMetadataPath) this.original = this.current
    return this.current
  }

  isCurrent(id: string | undefined): boolean {
    return !!id && this.current?.recordingId === id
  }

  assertCurrent(id: string | undefined): FileInfo {
    if (!this.isCurrent(id)) throw new Error('Recording changed. Run the operation again on the current recording.')
    return this.current!
  }

  async run<T>(id: string, work: () => T | Promise<T>): Promise<T> {
    this.assertCurrent(id)
    const result = await work()
    this.assertCurrent(id)
    return result
  }
}
