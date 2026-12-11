import http, { get, del } from '../utils/http';

// 問題排查 →「車況軌跡查詢」（側邊選單，系統管理者）：VMS VehicleState LOG 匯入後的軌跡與事件（後端暫存，當天午夜自動刪除）。
// 時間欄位（T、Start、End、From、To）都是 LOG 上的時間「當成 UTC 的毫秒數」，顯示時用 UTC 取值才不會被瀏覽器時區偏移

export interface VehicleLogFileInfo {
    Key: string
    Vehicle: string
    Source: string
    Bytes: number
    Samples: number
    Events: number
    Start: number
    End: number
    ImportedAt: string
}

export interface VehicleLogVehicleInfo {
    Name: string
    Start: number
    End: number
    Samples: number
    Events: number
    Files: number
}

export interface VehicleLogSummary {
    Schema: string
    CreatedAt: string | null
    /** 到期（自動刪除）時間：匯入當天的午夜 */
    ExpiresAt: string | null
    Vehicles: VehicleLogVehicleInfo[]
    Files: VehicleLogFileInfo[]
}

export interface VehicleLogImportResult {
    Source: string
    Bytes: number
    Lines: number
    SkippedLines: number
    Files: VehicleLogFileInfo[]
    Summary: VehicleLogSummary
}

export type VehicleLogEventKind = 'status' | 'alarm' | 'alarmClear' | 'cargo' | 'charging' | 'online' | 'task' | 'gap' | 'request'

export interface VehicleLogEvent {
    T: number
    Kind: VehicleLogEventKind
    /** 0＝一般、1＝警告、2＝異常 */
    Level: number
    Message: string
}

export interface VehicleLogAlarm {
    Id: number
    Level: number
    Description: string
}

/** Rows 每列：[T, X, Y, Theta, Status(MAIN_STATUS), Node, Cargo, Battery, Alarm(AlarmSets 索引，-1＝無)] */
export type VehicleLogRow = [number, number, number, number, number, number, number, number, number]
export const COL = { T: 0, X: 1, Y: 2, Theta: 3, Status: 4, Node: 5, Cargo: 6, Battery: 7, Alarm: 8 } as const

export interface VehicleLogTrack {
    Name: string
    Columns: string[]
    Rows: VehicleLogRow[]
    TotalRows: number
    AlarmSets: number[][]
    Alarms: Record<string, VehicleLogAlarm>
    Events: VehicleLogEvent[]
}

export interface VehicleLogTrackResult {
    From: number
    To: number
    Vehicles: VehicleLogTrack[]
}

const base = (schema: string) => `/api/Troubleshoot/${encodeURIComponent(schema)}`

export const getLogSummary = (schema: string) =>
    get<VehicleLogSummary>(base(schema)) as unknown as Promise<VehicleLogSummary>

export const clearLogs = (schema: string) =>
    del<VehicleLogSummary>(base(schema)) as unknown as Promise<VehicleLogSummary>

/** 查詢軌跡；from／to 為 LOG 上的時間字串（yyyy-MM-dd HH:mm:ss），省略為全部 */
export const getTrack = (schema: string, vehicles: string[], from?: string, to?: string) =>
    get<VehicleLogTrackResult>(`${base(schema)}/Track`, { vehicles: vehicles.join(','), from, to }, { timeout: 60000 }) as unknown as Promise<VehicleLogTrackResult>

/** 要上傳的 LOG 內容（一般檔案，或壓縮檔裡邊讀邊解壓的檔案） */
export interface LogSource {
    open(): Promise<ReadableStream<Uint8Array>>
}

/** 上傳一個 LOG 檔（瀏覽器支援時先 gzip 壓縮，約剩 1/40） */
export async function importLogFile(
    schema: string,
    source: LogSource,
    name: string,
    onProgress?: (sentRatio: number) => void,
    signal?: AbortSignal
): Promise<VehicleLogImportResult> {
    const canGzip = typeof CompressionStream !== 'undefined'
    const stream = await source.open()
    const body: Blob = await new Response(canGzip ? stream.pipeThrough(new CompressionStream('gzip')) : stream).blob()
    const res = await http.post<VehicleLogImportResult>(`${base(schema)}/Import`, body, {
        params: { name, gzip: canGzip },
        headers: { 'Content-Type': canGzip ? 'application/gzip' : 'application/octet-stream' },
        timeout: 0,
        signal,
        onUploadProgress: e => { if (e.total) onProgress?.(e.loaded / e.total) }
    })
    return res.data
}
