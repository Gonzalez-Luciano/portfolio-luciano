export interface JpegInfo {
  width: number
  height: number
  hasExif: boolean
}
export function readJpegInfo(buffer: Buffer): JpegInfo
