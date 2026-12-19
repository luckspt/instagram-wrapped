export interface ZipEntry {
  name: string
  compressionMethod: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

const EOCD_SIG = 0x06054b50
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50
const ZIP64_EOCD_SIG = 0x06064b50
const CDFH_SIG = 0x02014b50
const LFH_SIG = 0x04034b50

function readUint64AsNumber(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true)
  const high = view.getUint32(offset + 4, true)
  return high * 0x100000000 + low
}

/**
 * Reads only the ZIP Central Directory from the tail of a File using File.slice(),
 * so even multi-GB Instagram exports containing videos can be indexed instantly
 * and only the JSON files we need are ever read/decompressed.
 */
export async function listZipEntries(file: File): Promise<ZipEntry[]> {
  const tailSize = Math.min(file.size, 65557 + 256)
  const tailStart = file.size - tailSize
  const tailBuf = await file.slice(tailStart, file.size).arrayBuffer()
  const tailView = new DataView(tailBuf)

  let eocdPos = -1
  for (let i = tailView.byteLength - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === EOCD_SIG) {
      eocdPos = i
      break
    }
  }
  if (eocdPos === -1) {
    throw new Error('Could not find ZIP directory. Make sure this is a valid .zip file from Instagram.')
  }

  let cdSize = tailView.getUint32(eocdPos + 12, true)
  let cdOffset = tailView.getUint32(eocdPos + 16, true)

  // Check for ZIP64 locator right before EOCD
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const locPos = eocdPos - 20
    if (locPos >= 0 && tailView.getUint32(locPos, true) === ZIP64_EOCD_LOCATOR_SIG) {
      const zip64EocdOffset = readUint64AsNumber(tailView, locPos + 8)
      const z64Buf = await file.slice(zip64EocdOffset, zip64EocdOffset + 56).arrayBuffer()
      const z64View = new DataView(z64Buf)
      if (z64View.getUint32(0, true) === ZIP64_EOCD_SIG) {
        cdSize = readUint64AsNumber(z64View, 40)
        cdOffset = readUint64AsNumber(z64View, 48)
      }
    }
  }

  const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer()
  const cdView = new DataView(cdBuf)
  const decoder = new TextDecoder('utf-8')
  const entries: ZipEntry[] = []

  let pos = 0
  while (pos + 46 <= cdView.byteLength) {
    if (cdView.getUint32(pos, true) !== CDFH_SIG) break
    const compressionMethod = cdView.getUint16(pos + 10, true)
    let compressedSize = cdView.getUint32(pos + 20, true)
    let uncompressedSize = cdView.getUint32(pos + 24, true)
    const nameLen = cdView.getUint16(pos + 28, true)
    const extraLen = cdView.getUint16(pos + 30, true)
    const commentLen = cdView.getUint16(pos + 32, true)
    let localHeaderOffset = cdView.getUint32(pos + 42, true)

    const nameBytes = new Uint8Array(cdBuf, pos + 46, nameLen)
    const name = decoder.decode(nameBytes)

    // Parse ZIP64 extra field if needed
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      let extraPos = pos + 46 + nameLen
      const extraEnd = extraPos + extraLen
      while (extraPos + 4 <= extraEnd) {
        const headerId = cdView.getUint16(extraPos, true)
        const dataSize = cdView.getUint16(extraPos + 2, true)
        if (headerId === 0x0001) {
          let fieldPos = extraPos + 4
          if (uncompressedSize === 0xffffffff && fieldPos + 8 <= extraPos + 4 + dataSize) {
            uncompressedSize = readUint64AsNumber(cdView, fieldPos)
            fieldPos += 8
          }
          if (compressedSize === 0xffffffff && fieldPos + 8 <= extraPos + 4 + dataSize) {
            compressedSize = readUint64AsNumber(cdView, fieldPos)
            fieldPos += 8
          }
          if (localHeaderOffset === 0xffffffff && fieldPos + 8 <= extraPos + 4 + dataSize) {
            localHeaderOffset = readUint64AsNumber(cdView, fieldPos)
          }
          break
        }
        extraPos += 4 + dataSize
      }
    }

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    })

    pos += 46 + nameLen + extraLen + commentLen
  }

  return entries
}

export async function readZipEntryText(file: File, entry: ZipEntry): Promise<string> {
  // Read local file header to find exact start of compressed payload
  const lfhBuf = await file.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30).arrayBuffer()
  const lfhView = new DataView(lfhBuf)
  if (lfhView.getUint32(0, true) !== LFH_SIG) {
    throw new Error(`Invalid local header for ${entry.name}`)
  }
  const nameLen = lfhView.getUint16(26, true)
  const extraLen = lfhView.getUint16(28, true)
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen
  const dataBlob = file.slice(dataStart, dataStart + entry.compressedSize)

  if (entry.compressionMethod === 0) {
    return await dataBlob.text()
  }

  if (entry.compressionMethod === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Your browser does not support native ZIP decompression. Please unzip the file and drop the folder instead.')
    }
    const ds = new DecompressionStream('deflate-raw')
    const decompressedStream = dataBlob.stream().pipeThrough(ds)
    return await new Response(decompressedStream).text()
  }

  throw new Error(`Unsupported ZIP compression method (${entry.compressionMethod}) for ${entry.name}`)
}
