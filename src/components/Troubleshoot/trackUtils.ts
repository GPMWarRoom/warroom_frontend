import { AGV_STATUS_BY_CODE, AGV_STATUS_COLORS } from '@/utils/agvStatusColors.js'
import { COL, type VehicleLogAlarm, type VehicleLogEvent, type VehicleLogEventKind, type VehicleLogRow, type VehicleLogTrack } from '@/api/troubleshoot'
import type { MapTrackLine } from '../AGVC/maps/mapTypes'

// LOG 時間是「當成 UTC 的毫秒數」：一律用 UTC 取值，顯示的就是 LOG 上寫的時間

/** 兩筆資料相隔超過這個時間就不連線、不補間（上報中斷） */
export const GAP_MS = 15000

/** RealTimeAvailabilitys 的 MAIN_STATUS，與 AGVStatus 的 AGV_Status 相同 */
export const STATUS_LABELS: Record<number, string> = {
    0: 'Initializing', 1: 'IDLE', 2: 'RUN', 3: 'DOWN', 4: 'Charging', 5: 'Unknown'
}
export const STATUS_CODES = [1, 2, 3, 4, 0, 5]

const statusKey = (code: number) => (AGV_STATUS_BY_CODE as Record<number, string>)[code] ?? 'unknown'
export const statusColor = (code: number): string => (AGV_STATUS_COLORS as Record<string, string>)[statusKey(code)]
export const statusLabel = (code: number) => STATUS_LABELS[code] ?? String(code)

/** 地圖車輛圖示的 state（即時監控的 0 idle、1 run、2 down、3 charging）；其他狀態不套用 */
export const toMapState = (code: number) => ({ 1: 0, 2: 1, 3: 2, 4: 3 } as Record<number, number>)[code] ?? -1

/** 事件清單的一筆（多台車合在一起，帶上車號） */
export type TimelineEvent = VehicleLogEvent & { vehicle: string }

/** 依車輛上色時的顏色（與狀態色區隔） */
export const VEHICLE_COLORS = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#b388ff', '#ff8c42', '#90e0ef', '#ef476f', '#c5f277', '#f4a261']

export const EVENT_KIND_LABELS: Record<VehicleLogEventKind, string> = {
    status: '狀態',
    alarm: '異常',
    alarmClear: '異常解除',
    cargo: '載貨',
    charging: '充電',
    online: '上下線',
    task: '任務',
    gap: '上報中斷',
    request: '通訊'
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** yyyy-MM-dd HH:mm:ss（可帶毫秒） */
export function formatLogTime(ms: number, withMs = false) {
    const d = new Date(ms)
    const text = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
    return withMs ? `${text}.${pad(d.getUTCMilliseconds(), 3)}` : text
}

/** HH:mm:ss（可帶毫秒） */
export function formatClock(ms: number, withMs = false) {
    return formatLogTime(ms, withMs).slice(11)
}

/** yyyy-MM-dd HH:mm:ss → 毫秒數；格式不對回傳 NaN */
export function parseLogTime(text: string) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(text || '')
    if (!m) return NaN
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))
}

export function formatDuration(ms: number) {
    const s = Math.max(0, Math.round(ms / 1000))
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
    if (h) return `${h} 小時 ${m} 分`
    if (m) return `${m} 分 ${sec} 秒`
    return `${sec} 秒`
}

/** 最後一筆時間 ≤ t 的索引；都晚於 t 時回傳 -1 */
export function findRowIndex(rows: VehicleLogRow[], t: number) {
    let lo = 0, hi = rows.length - 1, found = -1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (rows[mid][COL.T] <= t) { found = mid; lo = mid + 1 } else hi = mid - 1
    }
    return found
}

export interface VehicleStateAt {
    /** 這一筆資料的時間 */
    t: number
    x: number
    y: number
    theta: number
    status: number
    node: number
    cargo: number
    battery: number
    alarms: VehicleLogAlarm[]
    /** 距離下一筆資料太久（上報中斷或 LOG 結束），位置可能不準 */
    stale: boolean
    /** 播放時間已超過這台車最後一筆資料 */
    ended: boolean
}

export function alarmsOf(track: VehicleLogTrack, alarmIndex: number): VehicleLogAlarm[] {
    if (alarmIndex < 0) return []
    return (track.AlarmSets[alarmIndex] || []).map(id => track.Alarms[id] ?? { Id: id, Level: 0, Description: '' })
}

const lerpAngle = (a: number, b: number, f: number) => {
    const diff = ((b - a + 540) % 360) - 180
    return a + diff * f
}

/** 播放時間 t 的車輛狀態（位置在兩筆之間補間） */
export function stateAt(track: VehicleLogTrack, t: number): VehicleStateAt | null {
    const rows = track.Rows
    const i = findRowIndex(rows, t)
    if (i < 0) return null
    const row = rows[i]
    const next = rows[i + 1]
    let x = row[COL.X], y = row[COL.Y], theta = row[COL.Theta]
    if (next && next[COL.T] - row[COL.T] <= GAP_MS && t > row[COL.T]) {
        const f = (t - row[COL.T]) / (next[COL.T] - row[COL.T])
        x += (next[COL.X] - x) * f
        y += (next[COL.Y] - y) * f
        theta = lerpAngle(theta, next[COL.Theta], f)
    }
    return {
        t: row[COL.T],
        x, y, theta,
        status: row[COL.Status],
        node: row[COL.Node],
        cargo: row[COL.Cargo],
        battery: row[COL.Battery],
        alarms: alarmsOf(track, row[COL.Alarm]),
        stale: t - row[COL.T] > GAP_MS,
        ended: !next && t > row[COL.T]
    }
}

/** 第一筆時間 ≥ t 的索引 */
function firstRowAtOrAfter(rows: VehicleLogRow[], t: number) {
    let lo = 0, hi = rows.length
    while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (rows[mid][COL.T] < t) lo = mid + 1
        else hi = mid
    }
    return lo
}

/**
 * 軌跡線：color 為 null 時依狀態上色（狀態改變就換一條線）；上報中斷的地方不連線。
 * 有 start／end 時只畫這段時間（時間軸縮放後的顯示範圍）
 */
export function buildTrackLines(track: VehicleLogTrack, color: string | null, start?: number, end?: number): MapTrackLine[] {
    const lines: MapTrackLine[] = []
    let current: MapTrackLine | null = null
    let prev: VehicleLogRow | null = null
    const rows = track.Rows
    const last = end ?? Infinity
    for (let i = start === undefined ? 0 : firstRowAtOrAfter(rows, start); i < rows.length && rows[i][COL.T] <= last; i++) {
        const row = rows[i]
        const rowColor = color ?? statusColor(row[COL.Status])
        const point: [number, number] = [row[COL.X], row[COL.Y]]
        const broken = prev && row[COL.T] - prev[COL.T] > GAP_MS
        if (!current || broken) {
            current = { coords: [point], color: rowColor }
            lines.push(current)
        } else if (current.color !== rowColor) {
            // 換顏色時新線從同一點開始，線段才會接起來
            current.coords.push(point)
            current = { coords: [point], color: rowColor }
            lines.push(current)
        } else {
            current.coords.push(point)
        }
        prev = row
    }
    return lines.filter(line => line.coords.length > 1 || lines.length === 1)
}

/** 播放時間 t 之前 windowMs 內走過的路（給地圖畫較粗的尾巴） */
export function trailAt(track: VehicleLogTrack, t: number, windowMs: number, current: VehicleStateAt | null): [number, number][] {
    if (!current || current.stale) return []
    const rows = track.Rows
    const end = findRowIndex(rows, t)
    if (end < 0) return []
    const coords: [number, number][] = []
    for (let i = end; i >= 0; i--) {
        const row = rows[i]
        if (t - row[COL.T] > windowMs) break
        if (i < end && rows[i + 1][COL.T] - row[COL.T] > GAP_MS) break
        coords.push([row[COL.X], row[COL.Y]])
    }
    coords.reverse()
    coords.push([current.x, current.y])
    return coords
}

/** 地圖上點擊位置最近的軌跡點（距離在 tolerance 內；有 start／end 時只找這段時間） */
export function nearestRow(tracks: VehicleLogTrack[], x: number, y: number, tolerance: number, start?: number, end?: number) {
    let best: { track: VehicleLogTrack; row: VehicleLogRow; dist: number } | null = null
    const limit = tolerance * tolerance
    const first = start ?? -Infinity, last = end ?? Infinity
    for (const track of tracks) {
        for (const row of track.Rows) {
            if (row[COL.T] < first || row[COL.T] > last) continue
            const dx = row[COL.X] - x, dy = row[COL.Y] - y
            const dist = dx * dx + dy * dy
            if (dist <= limit && (!best || dist < best.dist)) best = { track, row, dist }
        }
    }
    return best
}

/** 一段狀態（時間軸用） */
export interface StatusSpan {
    start: number
    end: number
    status: number
    /** 這段期間的異常等級：-1 無、0 警告、≥1 異常 */
    alarmLevel: number
}

/** 把資料列轉成狀態區段；相隔超過 GAP_MS 的地方留白 */
export function buildStatusSpans(track: VehicleLogTrack): StatusSpan[] {
    const spans: StatusSpan[] = []
    const rows = track.Rows
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const next = rows[i + 1]
        const end = next && next[COL.T] - row[COL.T] <= GAP_MS ? next[COL.T] : row[COL.T] + 1000
        const alarms = alarmsOf(track, row[COL.Alarm])
        const alarmLevel = alarms.length ? Math.max(...alarms.map(a => a.Level)) : -1
        const last = spans[spans.length - 1]
        if (last && last.end === row[COL.T] && last.status === row[COL.Status] && last.alarmLevel === alarmLevel) {
            last.end = end
        } else {
            spans.push({ start: row[COL.T], end, status: row[COL.Status], alarmLevel })
        }
    }
    return spans
}
