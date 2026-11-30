import type { EquipmentCategory, EquipmentListItem } from '@/api/equipmentList'

// 解析派車系統的設備參數檔（EQConfigs.json／WIPConfigs.json／ChargStationConfigs.json），
// 只取設備總表需要的欄位：名稱、IP、SECS ID（DeviceID）、通訊方式（ConnOptions.ConnMethod）

export const CATEGORY_LABELS: Record<EquipmentCategory, string> = {
    EQ: '設備',
    Rack: 'Rack',
    Charge: '充電站'
}
export const CATEGORIES: EquipmentCategory[] = ['EQ', 'Rack', 'Charge']

// 參數檔 ConnOptions.Notes.ConnMethod 的預設說明；檔案內有寫的話以檔案為準
const DEFAULT_CONN_METHODS: Record<number, string> = {
    0: 'MODBUS_TCP',
    1: 'MODBUS_RTU',
    2: 'TCPIP',
    3: 'SERIAL_PORT',
    4: 'MX',
    5: 'MC'
}
// 走序列埠的通訊方式：顯示 COM 埠而不是 Port
const SERIAL_CONN_METHODS = ['MODBUS_RTU', 'SERIAL_PORT']

export const isSerialConnMethod = (name: string) => SERIAL_CONN_METHODS.includes(name)

export interface ParsedEquipmentConfig {
    category: EquipmentCategory
    items: EquipmentListItem[]
}

const isObject = (value: unknown): value is Record<string, any> =>
    !!value && typeof value === 'object' && !Array.isArray(value)

/** 一筆設定看起來是設備：有連線設定，或有名稱與 DeviceID */
const isEquipmentEntry = (entry: unknown): entry is Record<string, any> =>
    isObject(entry) && (isObject(entry.ConnOptions) || ('Name' in entry && 'DeviceID' in entry))

/** 解析 Notes 內的「0:MODBUS_TCP | 1:MODBUS_RTU | ...」 */
function parseConnMethodNotes(note: unknown): Record<number, string> {
    const result: Record<number, string> = {}
    if (typeof note !== 'string') return result
    note.split('|').forEach(part => {
        const match = part.trim().match(/^(\d+)\s*:\s*(\S+)$/)
        if (match) result[Number(match[1])] = match[2]
    })
    return result
}

/** 判斷參數檔類別：先看內容（Rack 有欄列設定、充電站有充電器設定），再看檔名 */
function detectCategory(entries: Record<string, any>[], fileName: string): EquipmentCategory {
    if (entries.some(e => 'chip_brand' in e || 'ChargeCurve' in e || 'usableAGVList' in e)) return 'Charge'
    if (entries.some(e => ('Columns' in e && 'Rows' in e) || 'PortsOptions' in e)) return 'Rack'
    if (/charg/i.test(fileName)) return 'Charge'
    if (/wip|rack/i.test(fileName)) return 'Rack'
    return 'EQ'
}

const toText = (value: unknown) => (value == null ? '' : String(value).trim())
const toInt = (value: unknown) => {
    const n = Number(value)
    return value === null || value === '' || !Number.isFinite(n) ? null : Math.trunc(n)
}

export function parseEquipmentConfig(text: string, fileName: string): ParsedEquipmentConfig {
    let json: unknown
    try {
        json = JSON.parse(text.replace(/^﻿/, ''))
    } catch {
        throw new Error('檔案不是有效的 JSON')
    }

    // 參數檔是「名稱 → 設定」的物件；也接受設定陣列
    const pairs: [string, unknown][] = Array.isArray(json)
        ? json.map((entry, index) => [String(index), entry])
        : isObject(json) ? Object.entries(json) : []
    const entries = pairs.filter(([, entry]) => isEquipmentEntry(entry)) as [string, Record<string, any>][]
    if (entries.length === 0) {
        throw new Error('找不到設備設定，請匯入派車系統的 EQConfigs.json、WIPConfigs.json 或 ChargStationConfigs.json')
    }

    const category = detectCategory(entries.map(([, entry]) => entry), fileName)
    const items = entries.map(([key, entry]): EquipmentListItem => {
        const conn = isObject(entry.ConnOptions) ? entry.ConnOptions : {}
        const connMethod = toInt(conn.ConnMethod)
        const methodNames = { ...DEFAULT_CONN_METHODS, ...parseConnMethodNotes(conn.Notes?.ConnMethod) }
        return {
            Category: category,
            Name: toText(entry.Name) || key,
            IP: toText(conn.IP),
            Port: toInt(conn.Port),
            ComPort: toText(conn.ComPort),
            DeviceID: toText(entry.DeviceID),
            DeviceMultiID: Array.isArray(entry.DeviceMultiID)
                ? entry.DeviceMultiID.map(toText).filter(Boolean)
                : [],
            ConnMethod: connMethod,
            ConnMethodName: connMethod == null ? '' : (methodNames[connMethod] ?? `未知（${connMethod}）`)
        }
    })
    return { category, items }
}
