import { registerPlugin } from '@capacitor/core'

interface LocalStore {
  load(): Promise<{ snapshot: string; imageDirectory: string }>
  save(options: { snapshot: string }): Promise<void>
  pickPhotos(options: { limit: number }): Promise<{ images: { path: string; size: number }[] }>
  writeImage(options: { key: string; dataUri: string }): Promise<{ sizeBytes: number }>
  deleteImage(options: { key: string }): Promise<void>
}

export const nativeStore = registerPlugin<LocalStore>('LocalStore')
