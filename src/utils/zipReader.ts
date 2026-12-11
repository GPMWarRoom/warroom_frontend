// 在瀏覽器讀 zip（不需套件；問題排查匯入 LOG、更新與還原檢查更新檔）：讀中央目錄列出檔案；要用的檔才把那一段切出來，
// 用 DecompressionStream('deflate-raw') 邊讀邊解壓，不會把整個壓縮檔讀進記憶體

export interface ZipEntry {
    /** 壓縮檔內的路徑（一律用 / 分隔；資料夾以 / 結尾） */
    name: string
    /** 0＝未壓縮、8＝deflate */
    method: number
    flags: number
    compressedSize: number
    size: number
    localOffset: number
}

export class ZipError extends Error { }

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_ZIP64_EOCD = 0x06064b50
const EOCD_SIZE = 22
const MAX_COMMENT = 0xffff
const METHOD_NAMES: Record<number, string> = { 9: 'Deflate64', 12: 'BZip2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd' }

/** 瀏覽器是否能解 zip（deflate-raw 需要 Chrome／Edge 103、Firefox 113、Safari 16.4 以上） */
export function canUnzip() {
    try {
        new DecompressionStream('deflate-raw')
        return true
    } catch {
        return false
    }
}

async function readView(blob: Blob, start: number, end: number) {
    return new DataView(await blob.slice(start, end).arrayBuffer())
}

const u64 = (view: DataView, offset: number) => view.getUint32(offset, true) + view.getUint32(offset + 4, true) * 0x100000000

const utf8Strict = new TextDecoder('utf-8', { fatal: true })
let big5: TextDecoder | null | undefined

/** 檔名：有 UTF-8 旗標就用 UTF-8；沒有時先試 UTF-8，不合法再用 Big5（中文 Windows 內建壓縮的檔名） */
function decodeName(bytes: Uint8Array, flags: number) {
    if (flags & 0x800) return new TextDecoder().decode(bytes)
    try {
        return utf8Strict.decode(bytes)
    } catch {
        if (big5 === undefined) {
            try { big5 = new TextDecoder('big5') } catch { big5 = null }
        }
        return big5 ? big5.decode(bytes) : Array.from(bytes, b => String.fromCharCode(b)).join('')
    }
}

/** 列出壓縮檔裡的所有檔案與資料夾 */
export async function listZip(blob: Blob): Promise<ZipEntry[]> {
    if (blob.size < EOCD_SIZE) throw new ZipError('不是 zip 檔')
    const tailStart = Math.max(0, blob.size - EOCD_SIZE - MAX_COMMENT)
    const tail = await readView(blob, tailStart, blob.size)
    let eocd = -1
    for (let i = tail.byteLength - EOCD_SIZE; i >= 0; i--) {
        if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break }
    }
    if (eocd < 0) throw new ZipError('不是 zip 檔，或檔案沒有下載完整')

    let count = tail.getUint16(eocd + 10, true)
    let cdSize = tail.getUint32(eocd + 12, true)
    let cdOffset = tail.getUint32(eocd + 16, true)
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
        // ZIP64：EOCD 前面 20 bytes 是 ZIP64 定位記錄
        const locatorAt = tailStart + eocd - 20
        const locator = locatorAt >= 0 ? await readView(blob, locatorAt, locatorAt + 20) : null
        if (!locator || locator.getUint32(0, true) !== SIG_ZIP64_LOCATOR) throw new ZipError('zip 檔結構損壞')
        const z64At = u64(locator, 8)
        const z64 = await readView(blob, z64At, z64At + 56)
        if (z64.getUint32(0, true) !== SIG_ZIP64_EOCD) throw new ZipError('zip 檔結構損壞')
        count = u64(z64, 32)
        cdSize = u64(z64, 40)
        cdOffset = u64(z64, 48)
    }
    if (cdOffset + cdSize > blob.size) throw new ZipError('zip 檔不完整')

    const cd = await readView(blob, cdOffset, cdOffset + cdSize)
    const entries: ZipEntry[] = []
    let p = 0
    for (let n = 0; n < count; n++) {
        if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== SIG_CENTRAL) throw new ZipError('zip 檔目錄損壞')
        const flags = cd.getUint16(p + 8, true)
        const method = cd.getUint16(p + 10, true)
        let compressedSize = cd.getUint32(p + 20, true)
        let size = cd.getUint32(p + 24, true)
        const nameLen = cd.getUint16(p + 28, true)
        const extraLen = cd.getUint16(p + 30, true)
        const commentLen = cd.getUint16(p + 32, true)
        let localOffset = cd.getUint32(p + 42, true)
        const name = decodeName(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen), flags)

        // ZIP64 額外欄位：只有欄位值是 0xFFFFFFFF 的才會依序出現
        let e = p + 46 + nameLen
        const extraEnd = e + extraLen
        while (e + 4 <= extraEnd) {
            const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true)
            if (id === 0x0001) {
                let q = e + 4
                if (size === 0xffffffff) { size = u64(cd, q); q += 8 }
                if (compressedSize === 0xffffffff) { compressedSize = u64(cd, q); q += 8 }
                if (localOffset === 0xffffffff) { localOffset = u64(cd, q) }
            }
            e += 4 + len
        }

        entries.push({ name: name.replace(/\\/g, '/'), method, flags, compressedSize, size, localOffset })
        p = extraEnd + commentLen
    }
    return entries
}

/** 這個檔案壓縮後的內容（還沒解壓） */
async function rawData(blob: Blob, entry: ZipEntry) {
    if (entry.flags & 0x1) throw new ZipError(`${entry.name} 有密碼保護`)
    const head = await readView(blob, entry.localOffset, entry.localOffset + 30)
    if (head.getUint32(0, true) !== SIG_LOCAL) throw new ZipError(`${entry.name} 的位置不正確，zip 檔可能損壞`)
    const start = entry.localOffset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    return blob.slice(start, start + entry.compressedSize)
}

function checkMethod(entry: ZipEntry) {
    if (entry.method !== 0 && entry.method !== 8) {
        const method = METHOD_NAMES[entry.method] ?? `代碼 ${entry.method}`
        throw new ZipError(`${entry.name} 用的壓縮方式（${method}）瀏覽器無法解開，請改用一般 zip（Deflate）壓縮`)
    }
}

/** 讀取檔案內容（邊讀邊解壓） */
export async function openZipEntry(blob: Blob, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
    checkMethod(entry)
    const data = await rawData(blob, entry)
    if (entry.method === 0) return data.stream()
    return data.stream().pipeThrough(new DecompressionStream('deflate-raw')) as ReadableStream<Uint8Array>
}

/** 整個解出來（壓縮檔裡的壓縮檔要隨機讀取時用；未壓縮的直接切出來，不佔記憶體） */
export async function extractZipEntry(blob: Blob, entry: ZipEntry): Promise<Blob> {
    checkMethod(entry)
    if (entry.method === 0) return rawData(blob, entry)
    return new Response(await openZipEntry(blob, entry)).blob()
}
