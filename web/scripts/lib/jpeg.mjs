// Minimal JPEG header reader: dimensions from the SOF marker, EXIF from an APP1 "Exif\0\0" segment.
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

export function readJpegInfo(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error('not a JPEG')
  let offset = 2
  let size = null
  let hasExif = false
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) throw new Error('bad JPEG marker stream')
    const marker = buffer[offset + 1]
    if (marker === 0xff) { offset += 1; continue }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue }
    if (marker === 0xd9 || marker === 0xda) break
    const length = buffer.readUInt16BE(offset + 2)
    if (marker === 0xe1 && buffer.toString('latin1', offset + 4, offset + 10) === 'Exif\0\0') hasExif = true
    if (SOF_MARKERS.has(marker)) {
      size = { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) }
    }
    offset += 2 + length
  }
  if (!size) throw new Error('no SOF marker found')
  return { ...size, hasExif }
}
