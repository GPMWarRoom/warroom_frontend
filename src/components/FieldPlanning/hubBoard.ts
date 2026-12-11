import type { HubBoard, HubDevice, HubPort } from '@/api/hub'
import { CATEGORIES, CATEGORY_LABELS } from './equipmentConfig'

/** IP 比對用：去空白、不分大小寫（與後端相同） */
export const ipKey = (ip: string | null | undefined) => (ip ?? '').trim().toLowerCase()

/** 設備總表的網路設備，以 IP 查詢 */
export function buildDeviceMap(board: HubBoard): Map<string, HubDevice> {
    const map = new Map<string, HubDevice>()
    board.Devices.forEach(device => map.set(ipKey(device.IP), device))
    return map
}

/** equipment＝由設備總表帶入、manual＝手動登記、stale＝由設備總表帶入但設備總表已經沒有這個 IP */
export type PortState = 'equipment' | 'manual' | 'stale'

export const PORT_STATE_LABELS: Record<PortState, string> = {
    equipment: '設備總表',
    manual: '手動登記',
    stale: '設備總表已無此 IP'
}

export const PORT_STATE_TAG_TYPES: Record<PortState, 'primary' | 'success' | 'danger'> = {
    equipment: 'primary',
    manual: 'success',
    stale: 'danger'
}

export function portState(port: HubPort, devices: Map<string, HubDevice>): PortState {
    if (port.Source !== 'Equipment') return 'manual'
    return devices.has(ipKey(port.IP)) ? 'equipment' : 'stale'
}

/** 「設備 LD1、ULD1；充電站 CS1」 */
export function deviceNames(device: HubDevice): string {
    return CATEGORIES
        .map(category => {
            const names = device.Items.filter(item => item.Category === category).map(item => item.Name || '（未命名）')
            return names.length ? `${CATEGORY_LABELS[category]} ${names.join('、')}` : ''
        })
        .filter(Boolean)
        .join('；')
}

/** 「Hub-01 Port 3」 */
export const portLabel = (hubName: string, portNo: number) => `${hubName} Port ${portNo}`
