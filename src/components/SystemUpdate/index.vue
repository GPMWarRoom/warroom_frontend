<template>
    <div class="sys-update">
        <el-card class="panel" shadow="never">
            <template #header>
                <div class="card-header">
                    <div class="title">
                        <span>更新與還原</span>
                        <span class="sub" v-if="status">程式資料夾 {{ status.AppDir }}</span>
                    </div>
                    <el-button :icon="Refresh" :loading="loading" :disabled="jobRunning" @click="refresh">重新整理</el-button>
                </div>
            </template>

            <div class="body">
                <el-alert v-if="errorText" type="error" :closable="false" show-icon :title="errorText" />
                <el-alert v-for="text in status?.Check.Errors ?? []" :key="text" type="error" :closable="false" show-icon
                    :title="text" />
                <el-alert v-for="text in status?.Check.Notes ?? []" :key="text" type="info" :closable="false" show-icon
                    :title="text" />

                <!-- 執行中／結果 -->
                <el-alert v-if="job" :type="jobAlertType" :closable="!jobRunning" show-icon @close="job = null">
                    <template #title>{{ jobTitle }}</template>
                    <div class="job-body">
                        <div v-if="jobRunning" class="job-line">
                            <el-icon class="is-loading"><Loading /></el-icon>
                            <span>{{ job.offline ? '程式停止中或重新啟動中，稍候會自動連回…' : (job.message || '準備中…') }}</span>
                        </div>
                        <div v-else class="job-line">{{ job.message }}</div>
                        <div v-if="jobRunning" class="muted">
                            程式會停止約 1 分鐘，期間戰情室各頁面暫時無法更新資料；這個頁面不要關閉，完成後會顯示結果
                        </div>
                        <div v-if="jobRunning && job.longOffline" class="job-warn">
                            已經超過 {{ LONG_OFFLINE_MINUTES }} 分鐘連不上程式：更新可能失敗且程式沒有重新啟動。
                            請到主機查看 dashboardServer 外層資料夾的 update.log，必要時手動啟動程式；這個頁面會繼續等
                        </div>
                        <div v-if="job.reloadIn != null" class="job-line">
                            <span>程式已重新啟動，登入已失效；{{ job.reloadIn }} 秒後重新整理頁面載入新版畫面</span>
                            <el-button size="small" @click="reloadNow">立即重新整理</el-button>
                        </div>
                    </div>
                </el-alert>

                <div class="columns">
                    <!-- 更新 -->
                    <section class="block">
                        <div class="block-title">更新</div>
                        <div class="version" v-if="status">
                            <span>目前程式：{{ formatTime(status.Version.Program) }}</span>
                            <span>畫面：{{ formatTime(status.Version.Frontend) }}</span>
                            <span>啟動於 {{ formatTime(status.Version.StartedAt) }}</span>
                        </div>

                        <div class="drop-zone" :class="{ dragging: dragOver, disabled: !canUpload }"
                            @dragover.prevent="onDragOver" @dragleave="dragOver = false" @drop.prevent="onDrop"
                            @click="pickFile">
                            <template v-if="upload.running">
                                <div class="upload-name">{{ upload.name }}</div>
                                <el-progress :percentage="upload.percent" :stroke-width="10" class="upload-progress" />
                                <el-button size="small" @click.stop="cancelUpload">取消上傳</el-button>
                            </template>
                            <template v-else>
                                <el-icon class="drop-icon"><UploadFilled /></el-icon>
                                <div>把更新檔拖放到這裡，或<span class="link">點這裡選擇檔案</span></div>
                                <div class="muted">zip、rar、7z、tar.gz；上傳到 {{ status?.UpdateDir ?? 'update 資料夾' }}，會取代裡面原本的檔案</div>
                            </template>
                        </div>
                        <input ref="fileInput" type="file" hidden accept=".zip,.rar,.7z,.gz,.tgz,.xz,.txz,.tar"
                            @change="onPick" />
                        <div class="pending">
                            <div class="block-subtitle">待更新的檔案</div>
                            <div v-if="!status?.Pending.length" class="muted">update 資料夾沒有更新檔</div>
                            <div v-for="f in status?.Pending ?? []" :key="f.Name" class="pending-row">
                                <el-icon><Document /></el-icon>
                                <span class="name" :title="f.Name">{{ f.Name }}</span>
                                <span class="muted">{{ f.IsDirectory ? '資料夾' : formatBytes(f.Bytes) }} · {{ formatTime(f.Modified) }}</span>
                            </div>
                            <div v-if="packageNote" class="muted">{{ packageNote }}</div>
                            <div class="actions" v-if="status?.Pending.length">
                                <el-button type="primary" :icon="Upload" :disabled="!canStart" @click="confirmUpdate">開始更新</el-button>
                                <el-button :icon="Delete" :disabled="jobRunning || upload.running" @click="confirmDeletePending">移除</el-button>
                            </div>
                        </div>
                    </section>

                    <!-- 還原 -->
                    <section class="block">
                        <div class="block-title">還原</div>
                        <div class="muted">
                        </div>
                        <div class="table-wrap">
                            <el-table :data="status?.Backups ?? []" size="small" height="100%" highlight-current-row
                                :row-key="backupKey" :current-row-key="selectedKey" empty-text="沒有備份檔"
                                @current-change="onSelectBackup">
                                <el-table-column width="40">
                                    <template #default="{ row }">
                                        <el-radio :model-value="selectedKey" :value="backupKey(row)" @click.stop="onSelectBackup(row)">
                                            <span />
                                        </el-radio>
                                    </template>
                                </el-table-column>
                                <el-table-column label="備份檔" min-width="200">
                                    <template #default="{ row }">
                                        <span class="name" :title="row.Name">{{ row.Name }}</span>
                                        <el-tag v-if="row.Location === 'legacy'" size="small" type="info" effect="plain"
                                            title="舊版備份：放在外層資料夾，壓縮檔外面多包一層 dashboardServer 資料夾">舊版</el-tag>
                                    </template>
                                </el-table-column>
                                <el-table-column label="備份時間" width="160">
                                    <template #default="{ row }">{{ formatTime(row.Modified) }}</template>
                                </el-table-column>
                                <el-table-column label="大小" width="90" align="right">
                                    <template #default="{ row }">{{ formatBytes(row.Bytes) }}</template>
                                </el-table-column>
                            </el-table>
                        </div>
                        <div class="actions">
                            <el-button type="warning" :icon="RefreshLeft" :disabled="!canRestore" @click="confirmRestore">
                                還原為選取的備份
                            </el-button>
                        </div>
                    </section>
                </div>

                <!-- 紀錄 -->
                <section class="block log-block" v-if="status?.Log || status?.LaunchLog">
                    <div class="block-title">
                        <span>最近一次紀錄</span>
                        <span class="muted">update.log</span>
                    </div>
                    <pre class="log" v-if="status?.Log">{{ status.Log }}</pre>
                    <template v-if="status?.LaunchLog && showLaunchLog">
                        <div class="block-subtitle">update.sh 畫面輸出</div>
                        <pre class="log">{{ status.LaunchLog }}</pre>
                    </template>
                </section>
            </div>
        </el-card>
    </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Document, Loading, Refresh, RefreshLeft, Upload, UploadFilled } from '@element-plus/icons-vue'
import {
    deletePendingPackage, getUpdateProgress, getUpdateStatus, startRestore, startUpdate, uploadUpdatePackage,
    type UpdateFileInfo, type UpdateStatus
} from '@/api/update'
import { errorMessage } from '@/utils/http'
import { listZip } from '@/utils/zipReader'
import { useSessionRef, writeSession } from '@/composables/useSessionState'

const props = defineProps<{ active: boolean }>()

const APP_NAME = 'dashboardServer'
const ARCHIVE_EXT = /\.(zip|rar|7z|tar\.gz|tgz|tar\.xz|txz|tar)$/i
/** 開始後多久還沒看到 update.sh 寫狀態，就當作沒有啟動 */
const START_TIMEOUT_MS = 60 * 1000
const LONG_OFFLINE_MINUTES = 3
const POLL_MS = 1500
const RELOAD_SECONDS = 5

const status = ref<UpdateStatus | null>(null)
const loading = ref(false)
const errorText = ref('')

// ---------- 狀態 ----------
async function refresh() {
    loading.value = true
    try {
        status.value = await getUpdateStatus()
        errorText.value = ''
        adoptRunningJob()
    } catch (err) {
        errorText.value = `無法取得更新狀態：${errorMessage(err)}`
    } finally {
        loading.value = false
    }
}

const canUpload = computed(() => !!status.value?.Supported && !jobRunning.value && !upload.running)
const canStart = computed(() => !!status.value?.Supported && !status.value.Check.Errors.length && !jobRunning.value
    && !upload.running && status.value.Pending.length === 1)
const canRestore = computed(() => !!status.value?.Supported && !status.value.Check.Errors.length && !jobRunning.value
    && !upload.running && !!selectedBackup.value)

// ---------- 上傳 ----------
const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)
const upload = reactive({ running: false, name: '', percent: 0 })
let uploadController: AbortController | null = null
/** 剛上傳的檔案內容摘要（zip 才看得到） */
const packageNote = ref('')

function pickFile() {
    if (canUpload.value) fileInput.value?.click()
}

function onPick(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) uploadFile(file)
}

function onDragOver(e: DragEvent) {
    if (!canUpload.value) return
    dragOver.value = true
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
}

function onDrop(e: DragEvent) {
    dragOver.value = false
    if (!canUpload.value) return
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length !== 1) {
        ElMessage.warning('一次放一個更新檔')
        return
    }
    uploadFile(files[0])
}

/** zip 先在瀏覽器檢查內容：Windows 版擋下、外面多包一層資料夾提醒；回傳內容摘要，null 表示不上傳 */
async function inspectZip(file: File): Promise<string | null> {
    let names: string[]
    try {
        names = (await listZip(file)).map(e => e.name).filter(n => !n.endsWith('/'))
    } catch (err) {
        await ElMessageBox.alert(`無法讀取 ${file.name}：${errorMessage(err)}`, '更新檔有問題', { type: 'error' })
        return null
    }
    if (!names.length) {
        await ElMessageBox.alert(`${file.name} 是空的壓縮檔`, '更新檔有問題', { type: 'error' })
        return null
    }
    const exe = names.find(n => n.split('/').pop()?.toLowerCase() === `${APP_NAME}.exe`.toLowerCase())
    if (exe) {
        await ElMessageBox.alert(
            `壓縮檔裡有 ${exe}，這是 Windows 版的程式，現場的 Ubuntu 無法執行。` +
            '請用發佈設定 FolderProfile1（linux-x64）發佈，再把發佈資料夾裡的檔案直接壓縮（只包一層）。',
            '不能用 Windows 版更新', { type: 'error' })
        return null
    }
    const tops = new Set(names.map(n => n.split('/')[0]))
    const isMain = (n: string) => n === APP_NAME || n === `${APP_NAME}.dll`
    if (tops.size === 1 && names.every(n => n.includes('/'))) {
        const top = Array.from(tops)[0]
        if (names.some(n => isMain(n.slice(top.length + 1)))) {
            try {
                await ElMessageBox.confirm(
                    `壓縮檔外面多包了一層資料夾「${top}」，請只包一層（壓縮檔最上層直接是 ${APP_NAME}、wwwroot…）。` +
                    'update.sh 仍找得到裡面的程式，要直接上傳嗎？',
                    '打包層數', { type: 'warning', confirmButtonText: '仍要上傳', cancelButtonText: '取消' })
            } catch {
                return null
            }
        }
    }
    if (names.some(isMain)) {
        return `內容：完整程式（${names.length} 個檔案${names.includes(APP_NAME) ? '' : '，沒有 Linux 執行檔 dashboardServer，只更新 dll'}）`
    }
    const parts = Array.from(tops).slice(0, 6).join('、')
    return `內容：部分檔案（${parts}${tops.size > 6 ? '…' : ''}，共 ${names.length} 個檔案）`
}

async function uploadFile(file: File) {
    if (!ARCHIVE_EXT.test(file.name)) {
        ElMessage.warning('更新檔要是壓縮檔：zip、rar、7z、tar.gz、tgz、tar.xz、tar')
        return
    }
    if (status.value && file.size > status.value.MaxPackageBytes) {
        ElMessage.warning(`更新檔不可超過 ${formatBytes(status.value.MaxPackageBytes)}`)
        return
    }
    let note = ''
    if (/\.zip$/i.test(file.name)) {
        const result = await inspectZip(file)
        if (result == null) return
        note = result
    } else {
        note = '這個格式在瀏覽器看不到內容，開始更新時會在主機上解壓檢查（Windows 版會被擋下，程式不會停止）'
    }
    const replacing = status.value?.Pending.filter(f => f.Name !== file.name) ?? []
    if (replacing.length) {
        try {
            await ElMessageBox.confirm(`update 資料夾裡原本的 ${replacing.map(f => f.Name).join('、')} 會被取代。`, '上傳更新檔', {
                type: 'warning', confirmButtonText: '上傳', cancelButtonText: '取消'
            })
        } catch {
            return
        }
    }

    uploadController = new AbortController()
    Object.assign(upload, { running: true, name: file.name, percent: 0 })
    try {
        await uploadUpdatePackage(file, ratio => { upload.percent = Math.min(99, Math.round(ratio * 100)) }, uploadController.signal)
        packageNote.value = note
        ElMessage.success(`已上傳 ${file.name}，確認後按「開始更新」`)
    } catch (err: any) {
        if (uploadController.signal.aborted) ElMessage.info('已取消上傳')
        else ElMessage.error(`上傳失敗：${errorMessage(err)}`)
    } finally {
        upload.running = false
        uploadController = null
        refresh()
    }
}

function cancelUpload() {
    uploadController?.abort()
}

async function confirmDeletePending() {
    const names = status.value?.Pending.map(f => f.Name).join('、') ?? ''
    try {
        await ElMessageBox.confirm(`從主機刪除 update 資料夾裡的 ${names}？`, '移除更新檔', {
            type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消'
        })
    } catch {
        return
    }
    try {
        await deletePendingPackage()
        packageNote.value = ''
        ElMessage.success('已移除')
    } catch (err) {
        ElMessage.error(errorMessage(err))
    }
    refresh()
}

// ---------- 還原 ----------
const backupKey = (row: UpdateFileInfo) => `${row.Location}/${row.Name}`
const selectedKey = ref('')
const selectedBackup = computed(() => status.value?.Backups.find(b => backupKey(b) === selectedKey.value) ?? null)

function onSelectBackup(row: UpdateFileInfo | null) {
    if (row) selectedKey.value = backupKey(row)
}

// ---------- 開始更新／還原 ----------
interface Job {
    mode: 'update' | 'restore'
    target: string
    /** 後端啟動 update.sh 的時間（主機時間），用來分辨狀態檔是不是這一次的 */
    launchedAt: string
    /** 瀏覽器開始等的時間 */
    localStart: number
    state: 'running' | 'success' | 'failed'
    message: string
    /** 等待期間連不上後端：程式已停止、重新啟動過（登入會失效） */
    offline: boolean
    sawOffline: boolean
    /** 這次連不上從什麼時候開始（瀏覽器時間）；連太久代表程式可能沒有重新啟動 */
    offlineSince?: number | null
    longOffline?: boolean
    reloadIn?: number | null
}

// 存在 sessionStorage：頁面自動重新整理後繼續等結果
const job = useSessionRef<Job | null>('update-job', null, v => v === null || typeof v === 'object')
watch(job, value => writeSession('update-job', value), { deep: true })   // useSessionRef 只看整個換掉
const jobRunning = computed(() => job.value?.state === 'running')
const jobTitle = computed(() => {
    const j = job.value
    if (!j) return ''
    const what = j.mode === 'restore' ? `還原為 ${j.target}` : `以 ${j.target} 更新`
    if (j.state === 'running') return `${what}…`
    return j.state === 'success' ? `${what}：完成` : `${what}：失敗`
})
const jobAlertType = computed(() => job.value?.state === 'success' ? 'success' : job.value?.state === 'failed' ? 'error' : 'info')
const showLaunchLog = computed(() => status.value?.Run?.State === 'failed')

async function confirmUpdate() {
    const pkg = status.value?.Pending[0]
    if (!pkg) return
    try {
        await ElMessageBox.confirm(
            `用 ${pkg.Name} 更新程式。\n\n` +
            '程式會停止約 1 分鐘（期間戰情室無法更新資料），更新前會先把整個程式備份到 backup 資料夾，' +
            '更新後自動啟動程式；任何一步失敗會自動還原。appsettings.json 與現場資料不會被覆蓋。',
            '開始更新', { type: 'warning', confirmButtonText: '開始更新', cancelButtonText: '取消' })
    } catch {
        return
    }
    await launch('update', pkg.Name, startUpdate)
}

async function confirmRestore() {
    const backup = selectedBackup.value
    if (!backup) return
    try {
        await ElMessageBox.confirm(
            `把程式還原為 ${backup.Name}（${formatTime(backup.Modified)} 的備份）。\n\n` +
            '程式會停止約 1 分鐘；還原前會先把目前的程式備份到 backup 資料夾（還原錯了可以再還原回來）。' +
            '設備總表、網路 Hub、問題排查暫存、appsettings.json 與 update.sh 保留目前版本。',
            '還原', { type: 'warning', confirmButtonText: '開始還原', cancelButtonText: '取消' })
    } catch {
        return
    }
    await launch('restore', backup.Name, () => startRestore(backup))
}

async function launch(mode: Job['mode'], target: string, start: () => Promise<{ LaunchedAt: string }>) {
    try {
        const res = await start()
        job.value = {
            mode, target, launchedAt: res.LaunchedAt, localStart: Date.now(), state: 'running',
            message: '', offline: false, sawOffline: false, reloadIn: null
        }
        startPolling()
    } catch (err) {
        ElMessage.error({ message: errorMessage(err), duration: 8000 })
        refresh()
    }
}

/** 別的分頁或別人開始的更新：接著等結果 */
function adoptRunningJob() {
    const run = status.value?.Run
    if (!status.value?.Running || !run || jobRunning.value) return
    job.value = {
        mode: run.Mode === 'restore' ? 'restore' : 'update',
        target: (run.Mode === 'restore' ? run.Restore : run.Package) || '',
        launchedAt: run.Started || new Date().toISOString(),
        localStart: Date.now(), state: 'running', message: run.Message, offline: false, sawOffline: false, reloadIn: null
    }
    startPolling()
}

// .NET 的時間有 7 位小數，統一成 3 位再解析
const parseTime = (text: string | null | undefined) => text ? Date.parse(text.replace(/(\.\d{3})\d+/, '$1')) : NaN

let pollTimer: number | undefined
let polling = false

function startPolling() {
    window.clearInterval(pollTimer)
    pollTimer = window.setInterval(poll, POLL_MS)
    poll()
}

function stopPolling() {
    window.clearInterval(pollTimer)
    pollTimer = undefined
}

async function poll() {
    const j = job.value
    if (!j || j.state !== 'running') {
        stopPolling()
        return
    }
    if (polling) return
    polling = true
    try {
        const res = await getUpdateProgress()
        j.offline = false
        j.offlineSince = null
        j.longOffline = false
        const run = res.Run
        const isThisRun = !!run && parseTime(run.Started) >= parseTime(j.launchedAt) - 5000
        if (run && isThisRun) {
            if (run.State === 'running') j.message = run.Message
            else finish(run.State === 'success', run.Message)
        } else if (Date.now() - j.localStart > START_TIMEOUT_MS) {
            finish(false, 'update.sh 沒有開始執行（一分鐘內沒有寫入狀態），請看下方 update.sh 畫面輸出')
        }
    } catch {
        // 連不上：update.sh 正在停止、重新啟動程式
        j.offline = true
        j.sawOffline = true
        j.offlineSince ??= Date.now()
        j.longOffline = Date.now() - j.offlineSince > LONG_OFFLINE_MINUTES * 60 * 1000
    } finally {
        polling = false
    }
}

let reloadTimer: number | undefined

function finish(ok: boolean, message: string) {
    const j = job.value
    if (!j) return
    stopPolling()
    j.state = ok ? 'success' : 'failed'
    j.message = message
    j.offline = false
    j.longOffline = false
    if (j.sawOffline) {
        // 程式重新啟動過：登入已失效、畫面可能也更新了，重新整理後由「管理與設定」顯示結果
        writeSession('update-result', { ok, mode: j.mode, target: j.target, message })
        j.reloadIn = RELOAD_SECONDS
        reloadTimer = window.setInterval(() => {
            if (!job.value || job.value.reloadIn == null) return
            job.value.reloadIn -= 1
            if (job.value.reloadIn <= 0) reloadNow()
        }, 1000)
    } else {
        // 程式沒有停止（例如更新檔檢查沒過）：登入還有效，直接更新畫面
        refresh()
    }
}

function reloadNow() {
    window.clearInterval(reloadTimer)
    job.value = null
    location.reload()
}

// 頁面重新整理後，還在等的工作接著等
if (jobRunning.value) startPolling()

// 切到這個頁籤時重新取得狀態（工作進行中由輪詢負責）
watch(() => props.active, active => { if (active && !jobRunning.value) refresh() }, { immediate: true })

onUnmounted(() => {
    stopPolling()
    window.clearInterval(reloadTimer)
})

// ---------- 格式 ----------
function formatTime(value: string | null | undefined) {
    if (!value) return '—'
    const t = parseTime(value)
    return Number.isNaN(t) ? value : dayjs(t).format('YYYY-MM-DD HH:mm:ss')
}

function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`
    const units = ['KB', 'MB', 'GB']
    let value = bytes / 1024
    let i = 0
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024
        i++
    }
    return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[i]}`
}
</script>

<style scoped>
.sys-update {
    height: 100%;
    width: 100%;
    padding: 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.panel :deep(.el-card__body) {
    flex: 1;
    min-height: 0;
    overflow: auto;
}

.card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
}

.title {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

.title .sub {
    font-size: 12px;
    font-weight: normal;
    opacity: 0.7;
}

.body {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px;
}

@media (max-width: 1100px) {
    .columns {
        grid-template-columns: minmax(0, 1fr);
    }
}

.block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    min-width: 0;
}

.block-title {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-weight: 600;
}

.block-subtitle {
    font-size: 13px;
    font-weight: 600;
}

.muted {
    font-size: 12px;
    opacity: 0.7;
}

.version {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    font-size: 13px;
}

.drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 120px;
    padding: 12px;
    text-align: center;
    border: 1px dashed var(--el-border-color);
    border-radius: 8px;
    cursor: pointer;
    transition: border-color 0.2s, background 0.2s;
}

.drop-zone:hover,
.drop-zone.dragging {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}

.drop-zone.disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.drop-icon {
    font-size: 32px;
    color: var(--el-color-primary);
}

.link {
    color: var(--el-color-primary);
}

.upload-name {
    font-weight: 600;
    word-break: break-all;
}

.upload-progress {
    width: 80%;
}

.pending {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.pending-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-right: 6px;
}

.pending-row .name {
    font-weight: 600;
}

.actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.table-wrap {
    height: 260px;
}

.job-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.job-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.job-warn {
    color: var(--el-color-warning);
    font-weight: 600;
}

.log {
    margin: 0;
    max-height: 320px;
    overflow: auto;
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-all;
    background: var(--el-fill-color-light);
    border-radius: 6px;
}
</style>
