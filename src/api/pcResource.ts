// api/pcResource.ts：管理與設定「電腦資源統計」（對應後端 PcResourceController，由後端呼叫各場域的 VMS）

import { get, post } from '../utils/http'

export interface PcResourceDisk {
    Label: string
    TotalGB: number
    FreeGB: number
    UsedGB: number
}

export interface PcResourceAgv {
    Name: string
    Connected: boolean
    /** null：車輛沒有回報 */
    FreeGB: number | null
}

export interface PcResourceField {
    Schema: string
    /** 派車主機 IP */
    Host: string
    Disks: PcResourceDisk[]
    /** 取不到派車電腦硬碟時的原因 */
    DiskError: string | null
    Agvs: PcResourceAgv[]
    /** 取不到車輛狀態時的原因 */
    AgvError: string | null
}

export interface PcResourceStatus {
    /** null：程式啟動後還沒更新過（結果只在後端記憶體） */
    Snapshot: { CollectedAt: string; Auto: boolean; Fields: PcResourceField[] } | null
    NextRun: string
}

/** 最近一次的結果，不會呼叫 VMS */
export const getPcResource = () =>
    get('/api/PcResource') as unknown as Promise<PcResourceStatus>

/** 立即重新取得；等所有場域的 VMS 回應或逾時（約 10 秒）才回傳 */
export const refreshPcResource = () =>
    post('/api/PcResource/Refresh', null, { timeout: 60000 }) as unknown as Promise<PcResourceStatus>
