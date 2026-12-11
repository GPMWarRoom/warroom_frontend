// api/update.ts：管理與設定「更新與還原」（對應後端 UpdateController，由後端啟動現場的 update.sh）

import http, { get, post, del } from '../utils/http'

export interface UpdateFileInfo {
    Name: string
    /** update：更新檔；backup：backup 資料夾的備份；legacy：舊版放在外層資料夾的備份 */
    Location: 'update' | 'backup' | 'legacy'
    Bytes: number
    IsDirectory: boolean
    Modified: string
}

export interface UpdateRun {
    /** running、success、failed */
    State: string
    /** update、restore */
    Mode: string
    Started: string
    Finished: string
    Package?: string
    Restore?: string
    Backup?: string
    Message: string
}

export interface UpdateStatus {
    AppDir: string
    UpdateDir: string
    BackupDir: string
    /** 這台主機能從網頁更新（Ubuntu 且 update.sh 是新版） */
    Supported: boolean
    Check: { Errors: string[]; Notes: string[] }
    Version: { Program: string | null; Frontend: string | null; StartedAt: string }
    Pending: UpdateFileInfo[]
    Backups: UpdateFileInfo[]
    Run: UpdateRun | null
    Running: boolean
    /** update.log 最後一次執行的段落 */
    Log: string
    /** update.sh 的畫面輸出（更新沒有開始時看原因） */
    LaunchLog: string
    MaxPackageBytes: number
}

export interface UpdateProgress {
    Running: boolean
    Run: Pick<UpdateRun, 'State' | 'Mode' | 'Started' | 'Finished' | 'Message'> | null
    Now: string
}

export const getUpdateStatus = () =>
    get('/api/Update', undefined, { timeout: 30000 }) as unknown as Promise<UpdateStatus>

/** 不需登入：程式重新啟動後登入會失效，仍要能看到結果 */
export const getUpdateProgress = () =>
    get('/api/Update/Progress', undefined, { timeout: 5000 }) as unknown as Promise<UpdateProgress>

/** 上傳更新檔（取代 update 資料夾裡原本的檔案） */
export async function uploadUpdatePackage(file: File, onProgress?: (ratio: number) => void, signal?: AbortSignal) {
    const res = await http.post<UpdateFileInfo>('/api/Update/Upload', file, {
        params: { name: file.name },
        headers: { 'Content-Type': 'application/octet-stream' },
        timeout: 0,
        signal,
        onUploadProgress: e => { if (e.total) onProgress?.(e.loaded / e.total) }
    })
    return res.data
}

export const deletePendingPackage = () =>
    del('/api/Update/Pending') as unknown as Promise<{ Deleted: number }>

export const startUpdate = () =>
    post('/api/Update/Start', null, { timeout: 60000 }) as unknown as Promise<{ LaunchedAt: string }>

export const startRestore = (backup: Pick<UpdateFileInfo, 'Name' | 'Location'>) =>
    post('/api/Update/Restore', { Name: backup.Name, Location: backup.Location }, { timeout: 60000 }) as unknown as Promise<{ LaunchedAt: string }>
