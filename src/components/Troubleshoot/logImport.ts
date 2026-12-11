import { reactive } from 'vue'
import { importLogFile } from '@/api/troubleshoot'
import { errorMessage } from '@/utils/http'
import { canUnzip, extractZipEntry, listZip, openZipEntry } from '@/utils/zipReader'

/** 要匯入的檔案 */
export interface PickedLogFile {
    /**
     * 相對路徑（例如 VehicleState/AGV_001/2025-10-21 10.log）；
     * 壓縮檔裡的檔案前面帶壓縮檔名（例如 AGVSLOG2025-10-21.zip/VMS/VehicleState/AGV_001/2025-10-21 10.log）
     */
    name: string
    /** 原始大小（壓縮檔裡的檔案為解壓後大小） */
    size: number
    /** 讀取內容（壓縮檔裡的檔案邊讀邊解壓） */
    open(): Promise<ReadableStream<Uint8Array>>
    /** 直接選到的檔案（展開壓縮檔時要隨機讀取） */
    blob?: Blob
    /** 從哪個壓縮檔解出來的 */
    archive?: string
    /** 壓縮檔裡沒有 VehicleState 資料夾，但內容看起來是 VehicleState LOG */
    vehicleState?: boolean
}

export interface ImportFailure {
    name: string
    message: string
}

const LOG_EXT = /\.(log|txt)$/i
const ZIP_EXT = /\.zip$/i
/** 瀏覽器解不開的壓縮格式 */
const OTHER_ARCHIVE_EXT = /\.(7z|rar|tar|tgz|gz|bz2|xz|zst)$/i
const VEHICLE_STATE_DIR = /(^|\/)VehicleState\//i
/** 壓縮檔裡的壓縮檔（例如 AGVSLOG.zip 裡的 VMS/2026-07-13.zip）最多往下找幾層 */
const MAX_ZIP_DEPTH = 3
/** 後端限制檔名 260 字；太長時只留後面（車號資料夾與檔名在後面） */
const MAX_NAME = 250
/** 壓縮檔裡沒有 VehicleState 資料夾時，每個資料夾抽一個檔看開頭（最多看幾個資料夾、每個讀多少） */
const MAX_SNIFF_DIRS = 300
const SNIFF_BYTES = 8192
/** VehicleState LOG 每一行都有 [VehicleState/車號] */
const VEHICLE_STATE_TAG = '[VehicleState/'

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** 進度顯示用：車號資料夾＋檔名（不同車的檔名常常一樣） */
const shortLabel = (path: string) => path.split('/').slice(-2).join('/')
const dirName = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function pickFile(file: File, name: string): PickedLogFile {
    return { name, size: file.size, blob: file, open: async () => file.stream() as ReadableStream<Uint8Array> }
}

/**
 * 篩選要上傳的檔案：只收 .log／.txt；有 VehicleState 子資料夾時（例如選了整個 VMS LOG 資料夾或壓縮檔）
 * 只收 VehicleState 底下的檔，避免把其他種類的 LOG 也傳上去。壓縮檔裡要在 VehicleState 底下，
 * 或內容看起來是 VehicleState LOG（見 sniffVehicleState）才收
 */
export function filterLogFiles(files: PickedLogFile[]): PickedLogFile[] {
    const logs = files.filter(f => LOG_EXT.test(baseName(f.name)))
    const vehicleState = logs.filter(f => f.vehicleState || VEHICLE_STATE_DIR.test(f.name))
    return (vehicleState.length ? vehicleState : logs.filter(f => !f.archive)).sort((a, b) => a.name.localeCompare(b.name))
}

/** <input type="file">（含資料夾選擇）選到的檔案 */
export function fromFileList(list: FileList | null): PickedLogFile[] {
    return Array.from(list || []).map(file => pickFile(file, (file as any).webkitRelativePath || file.name))
}

/** 拖放進來的檔案與資料夾（資料夾會展開所有子資料夾） */
export async function fromDataTransfer(dt: DataTransfer): Promise<PickedLogFile[]> {
    const entries = Array.from(dt.items || [])
        .map(item => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
        .filter((e): e is FileSystemEntry => !!e)
    if (!entries.length) return Array.from(dt.files || []).map(file => pickFile(file, file.name))

    const result: PickedLogFile[] = []
    const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
        if (entry.isFile) {
            const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
            result.push(pickFile(file, prefix + entry.name))
        } else if (entry.isDirectory) {
            const reader = (entry as FileSystemDirectoryEntry).createReader()
            // readEntries 一次最多回 100 筆，要讀到空為止
            for (;;) {
                const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
                if (!batch.length) break
                for (const child of batch) await walk(child, `${prefix}${entry.name}/`)
            }
        }
    }
    for (const entry of entries) await walk(entry, '')
    return result
}

export interface ExpandResult {
    /** 壓縮檔換成裡面的檔案，其他檔案照舊 */
    files: PickedLogFile[]
    /** 解不開的 zip */
    failures: ImportFailure[]
    /** 有 zip 但都沒有 VehicleState 資料夾 */
    zipCount: number
    /** 瀏覽器解不開的其他壓縮格式（7z、rar…） */
    unsupported: string[]
}

/** 把選到的 zip 展開成裡面的檔案（含 zip 裡的 zip）；只列目錄，內容等上傳時才邊讀邊解壓 */
export async function expandArchives(files: PickedLogFile[], onArchive?: (name: string) => void): Promise<ExpandResult> {
    const result: ExpandResult = { files: [], failures: [], zipCount: 0, unsupported: [] }
    for (const f of files) {
        if (f.blob && ZIP_EXT.test(f.name)) {
            result.zipCount++
            if (!canUnzip()) {
                result.failures.push({ name: f.name, message: '這個瀏覽器無法解壓縮 zip，請先解壓縮再匯入，或改用新版 Chrome／Edge' })
                continue
            }
            onArchive?.(f.name)
            try {
                const from = result.files.length
                await expandZip(f.blob, f.name, f.name, 0, result, onArchive)
                const inside = result.files.slice(from)
                if (!inside.some(x => VEHICLE_STATE_DIR.test(x.name))) await sniffVehicleState(inside)
            } catch (err) {
                result.failures.push({ name: f.name, message: `無法解壓縮：${errorMessage(err)}` })
            }
        } else if (OTHER_ARCHIVE_EXT.test(f.name)) {
            result.unsupported.push(f.name)
        } else {
            result.files.push(f)
        }
    }
    return result
}

async function expandZip(blob: Blob, label: string, archive: string, depth: number, result: ExpandResult,
    onArchive?: (name: string) => void) {
    const entries = (await listZip(blob)).filter(e => !e.name.endsWith('/'))
    const logs = entries.filter(e => LOG_EXT.test(baseName(e.name)))
    for (const entry of logs) {
        result.files.push({ name: `${label}/${entry.name}`, size: entry.size, archive, open: () => openZipEntry(blob, entry) })
    }
    // 這一層已經有 VehicleState 就不再往下找；有名稱像 VMS／VehicleState 的壓縮檔時只解這些，
    // 避免把無關的大檔（AGVS、MCS LOG）也解開
    if (depth >= MAX_ZIP_DEPTH || logs.some(e => VEHICLE_STATE_DIR.test(e.name))) return
    let nested = entries.filter(e => ZIP_EXT.test(e.name))
    const hinted = nested.filter(e => /vms|vehiclestate/i.test(e.name))
    if (hinted.length) nested = hinted
    for (const entry of nested) {
        const innerLabel = `${label}/${entry.name}`
        onArchive?.(innerLabel)
        try {
            // 壓縮過的內層 zip 要整個解到記憶體（約數十到一百多 MB）才能隨機讀取
            const inner = await extractZipEntry(blob, entry)
            await expandZip(inner, innerLabel, archive, depth + 1, result, onArchive)
        } catch (err) {
            result.failures.push({ name: innerLabel, message: `無法解壓縮：${errorMessage(err)}` })
        }
    }
}

/**
 * 壓縮檔裡沒有 VehicleState 資料夾（例如直接把 AGV_001、AGV_002 資料夾壓起來）時，
 * 每個資料夾抽第一個 LOG 檔讀開頭，有 [VehicleState/車號] 的資料夾才匯入
 */
async function sniffVehicleState(files: PickedLogFile[]) {
    const byDir = new Map<string, PickedLogFile[]>()
    for (const f of files) {
        if (!LOG_EXT.test(baseName(f.name))) continue
        const dir = dirName(f.name)
        if (!byDir.has(dir)) {
            if (byDir.size >= MAX_SNIFF_DIRS) break
            byDir.set(dir, [])
        }
        byDir.get(dir)!.push(f)
    }
    for (const group of Array.from(byDir.values())) {
        let head = ''
        try {
            head = await readHead(group[0], SNIFF_BYTES)
        } catch {
            continue // 解不開的等上傳時再列出錯誤
        }
        if (head.includes(VEHICLE_STATE_TAG)) group.forEach(f => { f.vehicleState = true })
    }
}

async function readHead(file: PickedLogFile, bytes: number) {
    const reader = (await file.open()).getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
        while (total < bytes) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
            total += value.length
        }
    } finally {
        reader.cancel().catch(() => undefined)
    }
    const all = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) { all.set(c, offset); offset += c.length }
    return new TextDecoder().decode(all.subarray(0, bytes))
}

/** 匯入進度（畫面顯示用） */
export function useLogImport() {
    const state = reactive({
        running: false,
        /** 正在展開的壓縮檔（展開完才開始上傳） */
        extracting: '',
        total: 0,
        done: 0,
        totalBytes: 0,
        doneBytes: 0,
        current: [] as string[],
        failures: [] as ImportFailure[],
        imported: 0,
        cancelled: false
    })
    let controller: AbortController | null = null

    const percent = () => (state.totalBytes ? Math.min(100, Math.round((state.doneBytes / state.totalBytes) * 100)) : 0)

    /** 展開壓縮檔（畫面顯示「解壓縮中」） */
    async function prepare(files: PickedLogFile[]) {
        Object.assign(state, { running: true, extracting: '…', failures: [], cancelled: false, total: 0, done: 0 })
        try {
            return await expandArchives(files, name => { state.extracting = name })
        } finally {
            state.running = false
            state.extracting = ''
        }
    }

    /** 依序上傳（同時 3 個）；earlierFailures 為展開壓縮檔時的錯誤，一起列出。回傳成功的檔數 */
    async function run(schema: string, files: PickedLogFile[], earlierFailures: ImportFailure[] = [], concurrency = 3) {
        controller = new AbortController()
        const signal = controller.signal
        Object.assign(state, {
            running: true, total: files.length, done: 0, imported: 0, cancelled: false,
            totalBytes: files.reduce((sum, f) => sum + f.size, 0), doneBytes: 0, current: [], failures: [...earlierFailures]
        })
        const queue = [...files]
        const inflight = new Map<string, number>()
        let completedBytes = 0
        const refreshBytes = () => {
            let partial = 0
            inflight.forEach(v => { partial += v })
            state.doneBytes = completedBytes + partial
        }

        const worker = async () => {
            while (queue.length && !signal.aborted) {
                const item = queue.shift()!
                const shortName = item.name.length > MAX_NAME ? `…${item.name.slice(-(MAX_NAME - 1))}` : item.name
                const label = shortLabel(item.name)
                state.current.push(label)
                inflight.set(item.name, 0)
                try {
                    await importLogFile(schema, item, shortName, ratio => {
                        inflight.set(item.name, ratio * item.size)
                        refreshBytes()
                    }, signal)
                    state.imported++
                } catch (err: any) {
                    if (signal.aborted) break
                    state.failures.push({ name: item.name, message: errorMessage(err) })
                } finally {
                    inflight.delete(item.name)
                    completedBytes += item.size
                    refreshBytes()
                    state.done++
                    const index = state.current.indexOf(label)
                    if (index >= 0) state.current.splice(index, 1)
                }
            }
        }
        try {
            await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker))
        } finally {
            state.running = false
            state.current = []
            controller = null
        }
        return state.imported
    }

    function cancel() {
        state.cancelled = true
        controller?.abort()
    }

    return { state, prepare, run, cancel, percent }
}
