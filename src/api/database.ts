import { get, post, del, apiUrl } from '../utils/http';

/** 資料表（Kind：r 資料表、p 分割表、m 實體化檢視表、f 外部表） */
export interface TableInfo {
    Name: string
    Kind: string
    SizeBytes: number
    RowEstimate: number
    ReadCount: number
    WriteCount: number
    LastRead: string | null
    LastWrite: string | null
    /** 目前持有此資料表鎖定（正在讀寫）的連線數 */
    LockSessions: number
    LockModes: string | null
}

export interface SchemaInfo {
    Name: string
    Owner: string
    /** 本系統設定的場域（appsettings Channels），系統持續讀取中 */
    IsSystemSchema: boolean
    /** 不可刪除的原因，null 表示可以刪除 */
    ProtectedReason: string | null
    TableCount: number
    SizeBytes: number
    LastRead: string | null
    LastWrite: string | null
    TablesInUse: number
    Tables: TableInfo[]
}

export interface DatabaseInfo {
    Name: string
    Owner: string
    SizeBytes: number | null
    /** 本系統正在使用的資料庫 */
    IsSystemDatabase: boolean
    ProtectedReason: string | null
    Connections: number
    ActiveConnections: number
    LastActivity: string | null
    Applications: string[]
    Clients: string[]
    LastRead: string | null
    LastWrite: string | null
    /** 無法讀取資料庫內容時的原因 */
    Error: string | null
    Schemas: SchemaInfo[]
}

export interface DatabaseOverview {
    ServerVersion: string
    SystemDatabase: string
    /** PostgreSQL 16 以上才有最後讀取時間 */
    HasReadTime: boolean
    /** 有權限讀資料檔修改時間；沒有時最後修改時間是用 autovacuum / analyze 估算 */
    HasFileTime: boolean
    /** 伺服器產生資料的時間（UTC） */
    GeneratedAt: string
    Databases: DatabaseInfo[]
}

/** 整台 PostgreSQL 的資料庫、schema、資料表與目前存取狀況 */
export function getDatabaseOverview(): Promise<DatabaseOverview> {
    return get('/api/Database/Overview', undefined, { timeout: 60000 }) as unknown as Promise<DatabaseOverview>;
}

/** 刪除整個資料庫；force 會中斷該資料庫目前的其他連線 */
export function dropDatabase(name: string, force: boolean): Promise<any> {
    return del('/api/Database/DropDatabase', { params: { name, force }, timeout: 60000 });
}

/** 刪除 schema（CASCADE，連同裡面所有資料表） */
export function dropSchema(database: string, schema: string): Promise<any> {
    return del('/api/Database/DropSchema', { params: { database, schema }, timeout: 60000 });
}

/** 匯出檔（伺服器上的 pg_dump 自訂格式檔，可用 pg_restore 還原） */
export interface DatabaseExportFile {
    Name: string
    SizeBytes: number
    CreatedAt: string
}

export interface PurgeTableResult {
    /** schema.table */
    Table: string
    Column: string
    Deleted: number
    Error: string | null
}

/** 匯出或清除舊資料的背景工作；同一時間只會有一個 */
export interface DatabaseJob {
    Id: string
    Kind: 'Export' | 'Purge'
    Database: string
    State: 'Running' | 'Succeeded' | 'Failed' | 'Canceled'
    CancelRequested: boolean
    StartedAt: string
    FinishedAt: string | null
    Message: string | null
    /** 目前處理中的資料表（schema.table） */
    CurrentTable: string | null
    /** 匯出：檔名與目前已寫出的大小 */
    FileName: string | null
    FileBytes: number
    /** 清除：刪除這個時間之前（不含）的資料 */
    Cutoff: string | null
    TableCount: number
    DoneTables: number
    DeletedRows: number
    /** 預覽時統計的預計刪除筆數，只用來顯示進度 */
    ExpectedRows: number
    Results: PurgeTableResult[]
}

export interface DatabaseExportList {
    /** 匯出檔存放的資料夾（伺服器上的路徑） */
    Directory: string
    FreeBytes: number | null
    Files: DatabaseExportFile[]
    Job: DatabaseJob | null
}

export interface PurgeColumnOption {
    Name: string
    /** 依此欄位判斷時會刪除的筆數 */
    Rows: number
}

/** 各 schema 同名的資料表合成一種（分割區合併到母表） */
export interface PurgeTableGroup {
    Name: string
    /** 包含此資料表的 schema.table */
    Tables: string[]
    /** 目前狀態 / 設定類的資料表，預設不勾選 */
    IsStateTable: boolean
    TotalRows: number
    DefaultColumn: string
    Columns: PurgeColumnOption[]
    /** 統計失敗的資料表與原因 */
    Errors: string[]
}

export interface PurgePreview {
    Database: string
    /** 刪除這個時間之前（不含）的資料 */
    Cutoff: string
    /** 早於這個時間的值視為異常（例如尚未完成時的預設值），不會刪除 */
    Floor: string
    Tables: PurgeTableGroup[]
    /** 沒有時間欄位、不會處理的資料表 */
    SkippedTables: string[]
}

export interface PurgeRequest {
    Database: string
    Year: number
    Month: number
    Tables: { Table: string; Column: string }[]
    ExpectedRows: number
}

/** 匯出檔清單、存放位置剩餘空間，以及目前（或最近一次）的背景工作 */
export function getDatabaseExports(): Promise<DatabaseExportList> {
    return get('/api/Database/Exports') as unknown as Promise<DatabaseExportList>;
}

/** 在背景匯出整個資料庫（pg_dump） */
export function startDatabaseExport(database: string): Promise<DatabaseJob> {
    return post('/api/Database/Export', undefined, { params: { database }, timeout: 30000 }) as unknown as Promise<DatabaseJob>;
}

export function deleteDatabaseExport(name: string): Promise<any> {
    return del('/api/Database/Export', { params: { name } });
}

/** 換一個一次性的下載憑證，組出瀏覽器可以直接開啟的下載網址 */
export async function getExportDownloadUrl(name: string): Promise<string> {
    const res = await post('/api/Database/ExportDownloadToken', undefined, { params: { name } }) as unknown as { token: string };
    return apiUrl(`/api/DatabaseExport/Download?token=${encodeURIComponent(res.token)}`);
}

/** 目前（或最近一次）的匯出 / 清除工作；伺服器重啟後沒有紀錄時回傳 null */
export async function getDatabaseJob(): Promise<DatabaseJob | null> {
    const res = await get('/api/Database/Job') as unknown as DatabaseJob | '';
    return res || null;
}

export function cancelDatabaseJob(): Promise<DatabaseJob> {
    return post('/api/Database/Job/Cancel') as unknown as Promise<DatabaseJob>;
}

/** 統計整個資料庫在選定月份 1 日之前、每種資料表會刪除的筆數（只讀不刪，資料量大時要幾分鐘） */
export function previewPurge(database: string, year: number, month: number, signal?: AbortSignal): Promise<PurgePreview> {
    return get('/api/Database/PurgePreview', { database, year, month }, { timeout: 15 * 60 * 1000, signal }) as unknown as Promise<PurgePreview>;
}

/** 在背景刪除勾選資料表在選定月份 1 日之前的資料 */
export function startPurge(request: PurgeRequest): Promise<DatabaseJob> {
    return post('/api/Database/Purge', request, { timeout: 60000 }) as unknown as Promise<DatabaseJob>;
}
