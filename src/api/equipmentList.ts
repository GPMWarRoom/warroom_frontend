import { get, put, del } from '../utils/http';

/** 設備總表類別：EQ 設備（EQConfigs.json）、Rack（WIPConfigs.json）、Charge 充電站（ChargStationConfigs.json） */
export type EquipmentCategory = 'EQ' | 'Rack' | 'Charge'

export interface EquipmentListItem {
    Category: EquipmentCategory
    Name: string
    IP: string
    Port: number | null
    ComPort: string
    /** SECS ID */
    DeviceID: string
    DeviceMultiID: string[]
    /** 參數檔 ConnOptions.ConnMethod（0:MODBUS_TCP、1:MODBUS_RTU、2:TCPIP、3:SERIAL_PORT、4:MX、5:MC） */
    ConnMethod: number | null
    ConnMethodName: string
}

export interface EquipmentListSource {
    Category: EquipmentCategory
    FileName: string
    ImportedAt: string
    Count: number
}

export interface EquipmentList {
    Schema: string
    Sources: EquipmentListSource[]
    Items: EquipmentListItem[]
}

/** 舊版後端沒有這支 API 時會回首頁 HTML，這裡把它當成不支援 */
function ensureList(res: any): EquipmentList {
    if (!res || typeof res !== 'object' || !Array.isArray(res.Items)) {
        throw new Error('後端尚未支援設備總表，請更新 dashboardServer')
    }
    return {
        Schema: res.Schema ?? '',
        Sources: Array.isArray(res.Sources) ? res.Sources : [],
        Items: res.Items
    }
}

const listUrl = (schema: string) => `/api/EquipmentList/${encodeURIComponent(schema)}`

/** 取得場域的設備總表 */
export async function getEquipmentList(schema: string): Promise<EquipmentList> {
    return ensureList(await get(listUrl(schema)))
}

/** 匯入一個類別：取代該場域同類別的舊資料，回傳整份設備總表 */
export async function importEquipmentList(schema: string, category: EquipmentCategory, fileName: string, items: EquipmentListItem[]): Promise<EquipmentList> {
    return ensureList(await put(`${listUrl(schema)}/${category}`, { FileName: fileName, Items: items }))
}

/** 移除場域的一個類別，回傳整份設備總表 */
export async function removeEquipmentCategory(schema: string, category: EquipmentCategory): Promise<EquipmentList> {
    return ensureList(await del(`${listUrl(schema)}/${category}`))
}
