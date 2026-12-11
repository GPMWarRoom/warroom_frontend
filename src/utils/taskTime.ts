import dayjs from 'dayjs'

/** 後端未填任務時間時給的是預設值（1970 年或更早，例如 0001-01-01），畫面一律顯示這個符號表示未知 */
export const UNKNOWN_TIME_TEXT = '---'

/** 後端直接回傳資料庫時間時是 ISO 格式（例如 2026-05-19T08:56:16.82Z，timestamptz 為 UTC） */
const ISO_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** 任務時間的顯示文字：空值或 1970 年以前的預設時間顯示 ---；ISO 時間轉成本地時間 YYYY-MM-DD HH:mm:ss，其餘原樣顯示 */
export function formatTaskTime(value: unknown): string {
    if (value === null || value === undefined || value === '') return UNKNOWN_TIME_TEXT
    const text = String(value)
    const year = Number(text.match(/^\s*(\d{4})/)?.[1])
    if (year && year <= 1970) return UNKNOWN_TIME_TEXT
    if (ISO_TIME_PATTERN.test(text)) {
        const time = dayjs(text)
        if (time.isValid()) return time.format('YYYY-MM-DD HH:mm:ss')
    }
    return text
}

/** 給 el-table-column 的 formatter 使用 */
export const taskTimeColumnFormatter = (_row: unknown, _column: unknown, cellValue: unknown) => formatTaskTime(cellValue)
