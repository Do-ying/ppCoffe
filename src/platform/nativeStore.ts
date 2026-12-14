import { registerPlugin } from '@capacitor/core'

interface LocalStore {
  load(): Promise<{ snapshot: string; imageDirectory: string }>
  save(options: { snapshot: string }): Promise<void>
  pickPhotos(options: { limit: number }): Promise<{ images: { path: string; size: number }[] }>
  writeImage(options: { key: string; dataUri: string }): Promise<{ sizeBytes: number }>
  readImage(options: { key: string }): Promise<{ base64: string }>
  exportBackup(options: { chunk: string; first: boolean; last: boolean }): Promise<void>
  deleteImage(options: { key: string }): Promise<void>
}

export const nativeStore = registerPlugin<LocalStore>('LocalStore')
