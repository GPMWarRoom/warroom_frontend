import { get, post, put, del } from '../utils/http';
import type { EquipmentCategory } from './equipmentList';

/** Equipment＝由設備總表帶入、Manual＝手動登記 */
export type HubPortSource = 'Equipment' | 'Manual'

/** 使用中的 port（沒列出的 port 是空的） */
export interface HubPort {
    PortNo: number
    Purpose: string
    IP: string
    Source: HubPortSource
    UpdateTime: string
}

export interface Hub {
    Id: number
    Seq: number
    Name: string
    Location: string
    Ports: HubPort[]
}

export interface HubDeviceItem {
    Category: EquipmentCategory
    Name: string
}

/** 設備總表中同一個 IP 的設備（占一個 port） */
export interface HubDevice {
    IP: string
    Items: HubDeviceItem[]
}

export interface HubBoard {
    Schema: string
    PortsPerHub: number
    MaxHubs: number
    Hubs: Hub[]
    /** 設備總表中走網路通訊的設備，依 IP 分組 */
    Devices: HubDevice[]
}

export interface HubSyncOptions {
    /** 釋放由設備總表帶入、但設備總表已經沒有該 IP 的 port */
    RemoveStale: boolean
    /** 空的 port 不夠時自動增加 Hub */
    AddHubs: boolean
}

export interface HubSyncResult {
    Board: HubBoard
    Added: number
    Removed: number
    HubsAdded: number
    Unassigned: number
}

/** 與後端相同的長度限制 */
export const HUB_NAME_MAX = 64
export const HUB_LOCATION_MAX = 128
export const HUB_PURPOSE_MAX = 128

/** 舊版後端沒有這支 API 時會回首頁 HTML，這裡把它當成不支援 */
function ensureBoard(res: any): HubBoard {
    if (!res || typeof res !== 'object' || !Array.isArray(res.Hubs)) {
        throw new Error('後端尚未支援網路 Hub，請更新 dashboardServer')
    }
    return {
        Schema: res.Schema ?? '',
        PortsPerHub: res.PortsPerHub || 16,
        MaxHubs: res.MaxHubs || 100,
        Hubs: res.Hubs.map((hub: any) => ({ ...hub, Ports: Array.isArray(hub.Ports) ? hub.Ports : [] })),
        Devices: Array.isArray(res.Devices) ? res.Devices : []
    }
}

const boardUrl = (schema: string) => `/api/NetworkHub/${encodeURIComponent(schema)}`

export async function getHubBoard(schema: string): Promise<HubBoard> {
    return ensureBoard(await get(boardUrl(schema)))
}

/** 調整 Hub 台數：增加時加在最後，減少時從最後一台刪起 */
export async function setHubCount(schema: string, count: number): Promise<HubBoard> {
    return ensureBoard(await put(`${boardUrl(schema)}/Count`, { Count: count }))
}

export async function updateHub(schema: string, hubId: number, name: string, location: string): Promise<HubBoard> {
    return ensureBoard(await put(`${boardUrl(schema)}/${hubId}`, { Name: name, Location: location }))
}

export async function deleteHub(schema: string, hubId: number): Promise<HubBoard> {
    return ensureBoard(await del(`${boardUrl(schema)}/${hubId}`))
}

/** 登記 port 為使用中（已登記則修改） */
export async function saveHubPort(schema: string, hubId: number, portNo: number, purpose: string, ip: string): Promise<HubBoard> {
    return ensureBoard(await put(`${boardUrl(schema)}/${hubId}/Ports/${portNo}`, { Purpose: purpose, IP: ip }))
}

export async function releaseHubPort(schema: string, hubId: number, portNo: number): Promise<HubBoard> {
    return ensureBoard(await del(`${boardUrl(schema)}/${hubId}/Ports/${portNo}`))
}

/** 從設備總表帶入有 IP 的設備 */
export async function syncHubEquipment(schema: string, options: HubSyncOptions): Promise<HubSyncResult> {
    const res: any = await post(`${boardUrl(schema)}/SyncEquipment`, options)
    return {
        Board: ensureBoard(res?.Board),
        Added: res?.Added ?? 0,
        Removed: res?.Removed ?? 0,
        HubsAdded: res?.HubsAdded ?? 0,
        Unassigned: res?.Unassigned ?? 0
    }
}
