<template>
    <div class="troubleshoot">
        <!-- 場域、layout、匯入／清除 -->
        <div class="ts-bar">
            <div class="group">
                <span class="label">場域</span>
                <el-select v-model="field" placeholder="選擇場域" filterable class="field-select" :disabled="importer.state.running">
                    <el-option v-for="item in realTimeData.agvcList" :key="item.value" :label="item.name" :value="item.value" />
                </el-select>
                <span class="layout-info" :class="{ error: !!layoutError }">
                    <template v-if="layoutLoading">Layout 撈取中…</template>
                    <template v-else-if="layoutError">Layout：{{ layoutError }}</template>
                    <template v-else-if="layoutData">Layout：{{ layoutPointCount }} 個點位</template>
                </span>
                <el-button size="small" text :loading="layoutLoading" :disabled="!field" @click="loadLayout(true)">
                    重新撈取 layout
                </el-button>
            </div>
            <div class="group">
                <el-button type="primary" :icon="FolderOpened" :disabled="!field || importer.state.running"
                    @click="folderInput?.click()">匯入資料夾</el-button>
                <el-button :icon="Document" :disabled="!field || importer.state.running" @click="fileInput?.click()">匯入檔案</el-button>
                <el-button type="danger" plain :icon="Delete" :disabled="!hasData || importer.state.running"
                    @click="confirmClear">清除資料</el-button>
                <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onPick" />
                <input ref="fileInput" type="file" multiple accept=".log,.txt,.zip,.7z,.rar" hidden @change="onPick" />
            </div>
        </div>

        <!-- 匯入進度與結果 -->
        <div v-if="importer.state.running" class="ts-import">
            <template v-if="importer.state.extracting">
                <el-icon class="is-loading"><Loading /></el-icon>
                <span>解壓縮中，尋找 VehicleState 資料夾</span>
                <span class="current">{{ importer.state.extracting }}</span>
            </template>
            <template v-else>
                <span>匯入中 {{ importer.state.done }}/{{ importer.state.total }} 個檔</span>
                <el-progress :percentage="importer.percent()" :stroke-width="10" class="progress" />
                <span class="current">{{ importer.state.current.join('、') }}</span>
                <el-button size="small" @click="importer.cancel()">取消</el-button>
            </template>
        </div>
        <el-alert v-else-if="importer.state.failures.length" type="warning" show-icon :closable="true"
            :title="`${importer.state.failures.length} 個檔無法匯入`" @close="importer.state.failures = []">
            <div class="failures">
                <div v-for="f in importer.state.failures.slice(0, 8)" :key="f.name">{{ f.name }}：{{ f.message }}</div>
                <div v-if="importer.state.failures.length > 8">…另外 {{ importer.state.failures.length - 8 }} 個</div>
            </div>
        </el-alert>

        <div class="ts-summary">
            <template v-if="hasData">
                <span>已匯入 {{ summary!.Vehicles.length }} 台車、{{ summary!.Files.length }} 個 LOG 檔（{{ summaryRange }}）</span>
                <el-popover placement="bottom-start" :width="560" trigger="click">
                    <template #reference>
                        <el-button size="small" text>檔案明細</el-button>
                    </template>
                    <el-table :data="summary!.Files" size="small" max-height="320">
                        <el-table-column prop="Vehicle" label="車號" width="90" />
                        <el-table-column prop="Source" label="檔案" min-width="180" show-overflow-tooltip />
                        <el-table-column label="時間" width="150">
                            <template #default="{ row }">{{ formatClock(row.Start) }}～{{ formatClock(row.End) }}</template>
                        </el-table-column>
                        <el-table-column prop="Samples" label="位置筆數" width="80" align="right" />
                        <el-table-column prop="Events" label="事件" width="60" align="right" />
                    </el-table>
                </el-popover>
                <span class="expiry">{{ expiryText }}</span>
            </template>
            <span v-else-if="summaryLoading">讀取匯入資料中…</span>
            <span v-else class="hint">
                匯入 VMS 的 VehicleState LOG（選 VehicleState 資料夾、單一車號資料夾、.log 檔或 LOG 壓縮檔 .zip，也可以直接拖放到地圖上；
                zip 會在瀏覽器解開，自動找出裡面〔含 zip 裡的 zip〕的 VehicleState 資料夾）。
                LOG 會先在瀏覽器壓縮再上傳，後端只保留解析後的軌跡；按「清除資料」立即刪除，沒按的話過了當天午夜自動刪除。
            </span>
        </div>

        <!-- 篩選 -->
        <div class="ts-filter">
            <span class="label">車輛</span>
            <el-select v-model="selectedVehicles" multiple collapse-tags collapse-tags-tooltip placeholder="選擇車輛"
                class="vehicle-select" :disabled="!hasData">
                <el-option v-for="v in summary?.Vehicles || []" :key="v.Name" :value="v.Name"
                    :label="`${v.Name}（${vehicleSpan(v)}）`">
                    <span class="option-dot" :style="{ background: vehicleColors[v.Name] }"></span>
                    {{ v.Name }}<span class="option-sub">{{ vehicleSpan(v) }}</span>
                </el-option>
            </el-select>
            <el-button type="primary" :icon="Search" :loading="querying" :disabled="!selectedVehicles.length"
                @click="query">查詢</el-button>
            <span class="label spacer">軌跡顏色</span>
            <el-radio-group v-model="colorMode" size="small">
                <el-radio-button value="status">依狀態</el-radio-button>
                <el-radio-button value="vehicle">依車輛</el-radio-button>
            </el-radio-group>
        </div>

        <div class="ts-main">
            <div class="ts-map" :class="{ dragging: dragOver }" @dragover.prevent="onDragOver" @dragleave="dragOver = false"
                @drop.prevent="onDrop">
                <AGVCMapBase v-if="field" :key="field" :mapId="`troubleshoot-map-${field}`" :mapModel="mapModel"
                    showMode="troubleshoot" :tracks="trackLines" :fitKey="fitKey" @mapClick="onMapClick" />
                <div class="legend" v-if="result">
                    <template v-if="colorMode === 'status'">
                        <span v-for="code in STATUS_CODES.slice(0, 4)" :key="code">
                            <i :style="{ background: statusColor(code) }"></i>{{ statusLabel(code) }}
                        </span>
                    </template>
                    <template v-else>
                        <span v-for="v in result.Vehicles" :key="v.Name">
                            <i :style="{ background: vehicleColors[v.Name] }"></i>{{ v.Name }}
                        </span>
                    </template>
                    <span class="legend-tip">點軌跡可跳到該時間</span>
                </div>
                <div v-if="dragOver" class="drop-mask">放開以匯入 LOG</div>
                <div v-else-if="!hasData && !importer.state.running && field" class="drop-hint">
                    把 VehicleState 資料夾或 LOG 壓縮檔（.zip）拖放到這裡匯入
                </div>
            </div>

            <div class="ts-side">
                <div class="side-title">車輛狀態<span v-if="result" class="side-time">{{ formatLogTime(cursor, true) }}</span></div>
                <div class="states" v-if="result">
                    <div v-for="s in vehicleStates" :key="s.name" class="state-card">
                        <div class="state-head">
                            <span class="dot" :style="{ background: vehicleColors[s.name] }"></span>
                            <b>{{ s.name }}</b>
                            <template v-if="s.state">
                                <span class="status-chip" :style="{ background: statusColor(s.state.status) }">
                                    {{ statusLabel(s.state.status) }}
                                </span>
                                <span class="battery" v-if="s.state.battery >= 0">電量 {{ s.state.battery }}%</span>
                            </template>
                        </div>
                        <div v-if="!s.state" class="muted">這個時間之前沒有資料</div>
                        <template v-else>
                            <div class="kv">X {{ s.state.x.toFixed(3) }}　Y {{ s.state.y.toFixed(3) }}　θ {{ s.state.theta.toFixed(1) }}°</div>
                            <div class="kv">最後經過 Tag {{ s.state.node }}　載貨狀態 {{ s.state.cargo }}</div>
                            <div v-for="a in s.state.alarms" :key="a.Id" class="alarm" :class="{ warn: a.Level < 1 }">
                                [{{ a.Id }}] {{ a.Description }}
                            </div>
                            <div v-if="s.state.ended" class="muted">已超過這台車最後一筆資料（{{ formatClock(s.state.t) }}）</div>
                            <div v-else-if="s.state.stale" class="warn-text">
                                距上一筆資料 {{ formatDuration(cursor - s.state.t) }}（上報中斷）
                            </div>
                        </template>
                    </div>
                </div>
                <div v-else class="muted side-empty">選擇車輛後按「查詢」</div>
                <div class="side-title">事件</div>
                <EventList class="events" :events="windowEvents" :cursor="cursor" :vehicleColors="vehicleColors"
                    :resetKey="fitKey" :inRange="isZoomed" @seek="seek" />
            </div>
        </div>

        <!-- 播放 -->
        <div class="ts-player" v-if="result && bounds && view">
            <div class="controls">
                <el-button circle size="small" :icon="DArrowLeft" title="上一個警告／異常" @click="jumpEvent(-1)" />
                <el-button circle type="primary" :icon="playing ? VideoPause : VideoPlay" @click="togglePlay" />
                <el-button circle size="small" :icon="DArrowRight" title="下一個警告／異常" @click="jumpEvent(1)" />
                <el-select v-model="speed" size="small" class="speed">
                    <el-option v-for="s in SPEEDS" :key="s" :value="s" :label="`×${s}`" />
                </el-select>
                <span class="clock">{{ formatLogTime(cursor) }}</span>
                <!-- 拉桿與下方時間軸用同一個顯示範圍 -->
                <el-slider v-model="cursor" :min="view.start" :max="view.end" :step="100" :show-tooltip="true"
                    :format-tooltip="(v: number) => formatClock(v)" class="slider" @input="pause" />
                <span class="muted range" :class="{ zoomed: isZoomed }">{{ formatClock(view.start) }}～{{ formatClock(view.end) }}</span>
                <el-button-group class="zoom">
                    <el-button size="small" :icon="ZoomIn" title="縮小時間範圍（以播放位置為中心）"
                        :disabled="view.end - view.start <= MIN_VIEW_MS" @click="zoomBy(0.5)" />
                    <el-button size="small" :icon="ZoomOut" title="擴大時間範圍" :disabled="!isZoomed" @click="zoomBy(2)" />
                    <el-button size="small" title="回到整段查詢範圍" :disabled="!isZoomed" @click="resetView()">全部</el-button>
                </el-button-group>
                <span v-if="!isZoomed" class="muted">時間軸上滾輪可縮放</span>
                <span v-if="sampledNote" class="muted">{{ sampledNote }}</span>
            </div>
            <StatusTimeline :tracks="result.Vehicles" :from="bounds.lo" :to="bounds.hi" :viewStart="view.start"
                :viewEnd="view.end" :cursor="cursor" :vehicleColors="vehicleColors" @seek="seek" @view="setView" />
        </div>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, watch, markRaw, onBeforeUnmount } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { FolderOpened, Document, Delete, Search, VideoPlay, VideoPause, DArrowLeft, DArrowRight, ZoomIn, ZoomOut, Loading } from '@element-plus/icons-vue'
import AGVCMapBase from '../AGVC/maps/AGVCMapBase.vue'
import StatusTimeline from './StatusTimeline.vue'
import EventList from './EventList.vue'
import { fetchLayout } from '@/api/map'
import { getLogSummary, clearLogs, getTrack, COL, type VehicleLogRow, type VehicleLogSummary, type VehicleLogTrackResult } from '@/api/troubleshoot'
import { errorMessage } from '@/utils/http'
import { realTimeStore } from '@/stores/realTime'
import { useSessionRef } from '@/composables/useSessionState'
import { useLogImport, filterLogFiles, fromFileList, fromDataTransfer, type PickedLogFile, type ExpandResult } from './logImport'
import {
    STATUS_CODES, VEHICLE_COLORS, statusColor, statusLabel, toMapState, formatLogTime, formatClock, formatDuration,
    stateAt, buildTrackLines, trailAt, nearestRow, type TimelineEvent
} from './trackUtils'

const props = defineProps<{
    /** 「問題排查」頁的「車況軌跡查詢」頁籤顯示中 */
    active: boolean
}>()

const realTimeData = realTimeStore()
const SPEEDS = [1, 2, 5, 10, 30, 60, 120]
/** 播放時地圖上顯示車輛最近多久的路徑 */
const TRAIL_MS = 30000
const EMPTY_MAP = { Points: {}, Segments: [] }

// ===== 場域 =====
const field = useSessionRef<string>('troubleshoot-field', realTimeData.selectedAgvc, v => typeof v === 'string' && v !== '')
const fieldLabel = computed(() => realTimeData.agvcList.find(item => item.value === field.value)?.name || field.value)

/** 選到的場域不在清單內時，改用場域資訊的場域，再不行就用清單第一個 */
watch(() => realTimeData.agvcList, list => {
    if (!list.length || list.some(item => item.value === field.value)) return
    field.value = list.some(item => item.value === realTimeData.selectedAgvc)
        ? realTimeData.selectedAgvc
        : list[0].value
}, { immediate: true })

// ===== Layout：後端快取沒有就向派車主機撈 =====
const layoutData = ref<any>(null)
const layoutLoading = ref(false)
const layoutError = ref('')
let layoutSeq = 0

async function loadLayout(refresh = false) {
    const schema = field.value
    const seq = ++layoutSeq
    layoutError.value = ''
    if (!refresh) layoutData.value = null
    if (!schema) return
    layoutLoading.value = true
    try {
        const data = await fetchLayout(schema, refresh)
        if (seq !== layoutSeq) return
        const mapData = data?.Points ? data : data?.Map
        if (!mapData?.Points) throw new Error('派車系統回傳的地圖沒有點位資料')
        layoutData.value = markRaw(mapData)
        if (refresh) ElMessage.success('已重新撈取 layout')
    } catch (err: any) {
        if (seq !== layoutSeq) return
        layoutError.value = err?.message || '撈取失敗'
    } finally {
        if (seq === layoutSeq) layoutLoading.value = false
    }
}

const layoutPointCount = computed(() => Object.keys(layoutData.value?.Points || {}).length)

// ===== 匯入的資料 =====
const summary = ref<VehicleLogSummary | null>(null)
const summaryLoading = ref(false)
const hasData = computed(() => !!summary.value?.Vehicles.length)

async function loadSummary() {
    const schema = field.value
    if (!schema) return
    summaryLoading.value = true
    try {
        const data = await getLogSummary(schema)
        if (schema !== field.value) return
        summary.value = data
        // 資料已到期刪除（或被別人清除）：清掉畫面上的查詢結果
        if (!data.Vehicles.length) resetResult()
    } catch (err) {
        if (schema === field.value) ElMessage.error(`讀取匯入資料失敗：${errorMessage(err)}`)
    } finally {
        summaryLoading.value = false
    }
}

const summaryRange = computed(() => {
    const list = summary.value?.Vehicles || []
    if (!list.length) return ''
    const start = Math.min(...list.map(v => v.Start)), end = Math.max(...list.map(v => v.End))
    return `${formatLogTime(start).slice(0, 16)}～${formatLogTime(end).slice(formatLogTime(end).slice(0, 10) === formatLogTime(start).slice(0, 10) ? 11 : 0, 16)}`
})

const expiryText = computed(() => {
    const raw = summary.value?.ExpiresAt
    if (!raw) return ''
    const exp = new Date(raw)
    const now = new Date()
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const when = exp.getTime() === tomorrow.getTime()
        ? '今晚 12 點'
        : `${exp.getFullYear()}-${String(exp.getMonth() + 1).padStart(2, '0')}-${String(exp.getDate()).padStart(2, '0')} ${String(exp.getHours()).padStart(2, '0')}:${String(exp.getMinutes()).padStart(2, '0')}`
    return `沒有按「清除資料」的話，${when}自動刪除`
})

/** 車輛顏色依匯入清單的順序固定，換篩選條件時不會變色 */
const vehicleColors = computed(() => {
    const colors: Record<string, string> = {}
    ;(summary.value?.Vehicles || []).forEach((v, i) => { colors[v.Name] = VEHICLE_COLORS[i % VEHICLE_COLORS.length] })
    return colors
})

// ===== 匯入 =====
const importer = useLogImport()
const folderInput = ref<HTMLInputElement>()
const fileInput = ref<HTMLInputElement>()
const dragOver = ref(false)

function onPick(e: Event) {
    const input = e.target as HTMLInputElement
    const files = fromFileList(input.files)
    input.value = ''
    startImport(files)
}

function onDragOver(e: DragEvent) {
    if (!field.value || importer.state.running) return
    if (Array.from(e.dataTransfer?.types || []).includes('Files')) dragOver.value = true
}

async function onDrop(e: DragEvent) {
    dragOver.value = false
    if (!field.value || importer.state.running || !e.dataTransfer) return
    try {
        startImport(await fromDataTransfer(e.dataTransfer))
    } catch (err) {
        ElMessage.error(`讀取拖放的檔案失敗：${errorMessage(err)}`)
    }
}

async function startImport(files: PickedLogFile[]) {
    const schema = field.value
    // zip 先列出裡面的檔案（含 zip 裡的 zip），上傳時才邊讀邊解壓
    const expanded = await importer.prepare(files)
    if (schema !== field.value) return
    const picked = filterLogFiles(expanded.files)
    if (!picked.length) {
        importer.state.failures = expanded.failures
        ElMessage.warning({ message: noLogMessage(expanded), duration: 6000 })
        return
    }
    const imported = await importer.run(schema, picked, expanded.failures)
    if (schema !== field.value) return
    await loadSummary()
    if (importer.state.cancelled) ElMessage.info(`已取消，完成 ${imported} 個檔`)
    else if (imported) ElMessage.success(`已匯入 ${imported} 個 LOG 檔`)

    // 還沒查詢過：自動選第一台車並查詢
    if (imported && !result.value && summary.value?.Vehicles.length) {
        if (!selectedVehicles.value.length) selectedVehicles.value = [summary.value.Vehicles[0].Name]
        query()
    }
}

function noLogMessage(r: ExpandResult) {
    const other = r.unsupported.length ? `；${r.unsupported.join('、')} 瀏覽器無法解開（只支援 zip），請先解壓縮再匯入` : ''
    if (r.zipCount) return `壓縮檔裡找不到 VehicleState 資料夾或 VehicleState LOG 檔${other}`
    if (r.unsupported.length) return `沒有可匯入的 LOG 檔${other}`
    return '沒有可匯入的 LOG 檔（副檔名 .log，或含 VehicleState 資料夾的 zip）'
}

async function confirmClear() {
    try {
        await ElMessageBox.confirm(
            `確定要清除「${fieldLabel.value}」已匯入的 LOG 嗎？後端暫存的軌跡會立即刪除，之後要重新匯入才能查看。`,
            '清除資料',
            { type: 'warning', confirmButtonText: '清除', cancelButtonText: '取消' }
        )
    } catch {
        return
    }
    try {
        summary.value = await clearLogs(field.value)
        resetResult()
        selectedVehicles.value = []
        ElMessage.success('已清除匯入的 LOG')
    } catch (err) {
        ElMessage.error(`清除失敗：${errorMessage(err)}`)
    }
}

// ===== 篩選與查詢（只選車輛，時間範圍用下方時間軸縮放） =====
const DAY_MS = 86400000
const selectedVehicles = ref<string[]>([])
const colorMode = useSessionRef<'status' | 'vehicle'>('troubleshoot-color', 'status', v => v === 'status' || v === 'vehicle')
/** 查詢回來的整段資料（資料量大時後端會抽樣） */
const baseResult = ref<VehicleLogTrackResult | null>(null)
/** 畫面用的資料：整段資料，縮放時把顯示範圍換成完整資料 */
const result = ref<VehicleLogTrackResult | null>(null)
const querying = ref(false)
const fitKey = ref(0)

/** 匯入的資料有哪幾天（車輛選單判斷要不要顯示日期）；LOG 時間當成 UTC，除以一天的毫秒數就是 LOG 上的日期 */
const dataDays = computed(() => {
    const days = new Set<number>()
    for (const file of summary.value?.Files || []) {
        const last = Math.floor(file.End / DAY_MS)
        for (let d = Math.floor(file.Start / DAY_MS); d <= last; d++) days.add(d)
    }
    return Array.from(days).sort((a, b) => a - b).map(d => formatLogTime(d * DAY_MS).slice(0, 10))
})
const multiDay = computed(() => dataDays.value.length > 1)

/** 車輛選單上的資料時段：單日只顯示時間，跨日才帶日期 */
function vehicleSpan(v: { Start: number; End: number }) {
    const text = (ms: number) => multiDay.value ? formatLogTime(ms).slice(5, 16) : formatClock(ms).slice(0, 5)
    return `${text(v.Start)}～${text(v.End)}`
}

/** 查詢選到的車輛匯入的全部資料；要看某一段時間用下方時間軸縮放 */
async function query() {
    if (!selectedVehicles.value.length) {
        ElMessage.warning('請選擇車輛')
        return
    }
    const schema = field.value
    querying.value = true
    pause()
    try {
        const data = await getTrack(schema, selectedVehicles.value)
        if (schema !== field.value) return
        const withRows = data.Vehicles.filter(v => v.Rows.length)
        if (!withRows.length) {
            ElMessage.warning('選到的車輛沒有資料')
            return
        }
        resetView(true)
        cancelDetail()
        baseResult.value = markRaw(data)
        result.value = markRaw(data)
        cursor.value = bounds.value?.lo ?? 0
        fitKey.value++
    } catch (err) {
        ElMessage.error(`查詢失敗：${errorMessage(err)}`)
    } finally {
        querying.value = false
    }
}

function resetResult() {
    pause()
    resetView(true)
    cancelDetail()
    baseResult.value = null
    result.value = null
}

/** 播放範圍：查詢範圍與實際資料的交集 */
const bounds = computed(() => {
    const data = result.value
    if (!data) return null
    let lo = Infinity, hi = -Infinity
    for (const v of data.Vehicles) {
        if (!v.Rows.length) continue
        lo = Math.min(lo, v.Rows[0][COL.T])
        hi = Math.max(hi, v.Rows[v.Rows.length - 1][COL.T])
    }
    if (!Number.isFinite(lo)) return null
    lo = Math.max(lo, data.From)
    hi = Math.min(hi, data.To)
    return { lo, hi: Math.max(lo + 1000, hi) }
})

/** 整段資料被抽樣的車 */
const sampledVehicles = computed(() =>
    (baseResult.value?.Vehicles || []).filter(v => v.TotalRows > v.Rows.length).map(v => v.Name))

const sampledNote = computed(() => {
    if (!sampledVehicles.value.length) return ''
    const names = sampledVehicles.value.join('、')
    if (!viewWindow.value) return `資料量大，已抽樣顯示（${names}）；縮放時間軸會載入該段完整資料`
    if (detailLoading.value) return '載入這段的完整資料中…'
    if (!detail.value) return `資料量大，已抽樣顯示（${names}）`
    return detail.value.full ? '這段為完整資料' : '這段資料量仍大，已抽樣顯示；再縮小範圍可看完整資料'
})

// ===== 播放 =====
const cursor = ref(0)
const playing = ref(false)
const speed = useSessionRef<number>('troubleshoot-speed', 10, v => SPEEDS.includes(v as number))
let raf = 0
let lastFrame = 0

function frame(ts: number) {
    if (!playing.value || !view.value) return
    const dt = lastFrame ? Math.min(ts - lastFrame, 250) : 0
    lastFrame = ts
    const next = cursor.value + dt * speed.value
    // 播到顯示範圍的結尾就停
    if (next >= view.value.end) {
        cursor.value = view.value.end
        pause()
        return
    }
    cursor.value = next
    raf = requestAnimationFrame(frame)
}

function togglePlay() {
    if (playing.value) {
        pause()
        return
    }
    if (!view.value) return
    if (cursor.value >= view.value.end || cursor.value < view.value.start) cursor.value = view.value.start
    playing.value = true
    lastFrame = 0
    raf = requestAnimationFrame(frame)
}

function pause() {
    playing.value = false
    cancelAnimationFrame(raf)
}

function seek(t: number) {
    const b = bounds.value, v = view.value
    if (!b || !v) return
    const target = Math.min(b.hi, Math.max(b.lo, t))
    // 跳到顯示範圍外（例如上一個／下一個警告）：範圍寬度不變，平移到以該時間為中心
    if (target < v.start || target > v.end) {
        const half = (v.end - v.start) / 2
        setView(target - half, target + half)
    }
    cursor.value = target
}

// ===== 時間軸顯示範圍：縮放／平移只改顯示，不重新查詢 =====
/** 最小顯示範圍 */
const MIN_VIEW_MS = 10_000
/** 縮放後的顯示範圍；null 為整段查詢範圍 */
const viewWindow = ref<{ start: number; end: number } | null>(null)
/** 拉桿、時間軸、地圖軌跡、事件清單、播放都只看這段 */
const view = computed(() => {
    const b = bounds.value
    if (!b) return null
    return viewWindow.value ?? { start: b.lo, end: b.hi }
})
const isZoomed = computed(() => !!viewWindow.value)

/** 設定顯示範圍：限制在查詢範圍內、至少 MIN_VIEW_MS；播放位置跑出範圍時拉回邊上 */
function setView(start: number, end: number) {
    const b = bounds.value
    if (!b || !Number.isFinite(start) || !Number.isFinite(end)) return
    const full = b.hi - b.lo
    const span = Math.min(full, Math.max(end - start, Math.min(MIN_VIEW_MS, full)))
    // 比最小範圍還窄時以中間為準撐開
    let s = end - start < span ? (start + end) / 2 - span / 2 : start
    s = Math.min(Math.max(s, b.lo), b.hi - span)
    viewWindow.value = span >= full - 1 ? null : { start: Math.round(s), end: Math.round(s + span) }
    const v = view.value!
    if (cursor.value < v.start) cursor.value = v.start
    else if (cursor.value > v.end) cursor.value = v.end
}

/** 以播放位置為中心縮放（播放位置不在範圍內時以範圍中間為中心） */
function zoomBy(factor: number) {
    const v = view.value
    if (!v) return
    const anchor = cursor.value >= v.start && cursor.value <= v.end ? cursor.value : (v.start + v.end) / 2
    setView(anchor - (anchor - v.start) * factor, anchor + (v.end - anchor) * factor)
}

/** 回到整段查詢範圍；immediate 時地圖軌跡也立即更新（換查詢結果時用，避免地圖用舊範圍縮放） */
function resetView(immediate = false) {
    viewWindow.value = null
    if (immediate) syncMapWindow()
}

/** 地圖軌跡用的範圍：拖曳或滾輪縮放時最多每 150ms 重畫一次地圖軌跡 */
const mapWindow = ref<{ start: number; end: number } | null>(null)
let mapWindowTimer = 0
watch(viewWindow, () => {
    if (mapWindowTimer) return
    mapWindowTimer = window.setTimeout(() => {
        mapWindowTimer = 0
        mapWindow.value = viewWindow.value
    }, 150)
})

function syncMapWindow() {
    clearTimeout(mapWindowTimer)
    mapWindowTimer = 0
    mapWindow.value = viewWindow.value
}

// ===== 縮放時載入該段完整資料 =====
// 整段資料被抽樣時，時間軸縮放停下來 400ms 後向後端要顯示範圍（前後各多抓半個範圍）的資料，
// 把這段換成完整資料；之後在已載入的範圍內縮放、平移就不再重抓
const detail = ref<{ start: number; end: number; full: boolean } | null>(null)
const detailLoading = ref(false)
let detailSeq = 0
let detailTimer = 0

function cancelDetail() {
    clearTimeout(detailTimer)
    detailSeq++
    detail.value = null
    detailLoading.value = false
}

watch(viewWindow, w => {
    const base = baseResult.value
    if (!base || !sampledVehicles.value.length) return
    if (!w) {
        // 回到整段：換回整段資料
        cancelDetail()
        if (result.value !== base) result.value = base
        return
    }
    const d = detail.value
    if (d && d.full && d.start <= w.start && d.end >= w.end) return
    clearTimeout(detailTimer)
    detailSeq++
    detailTimer = window.setTimeout(() => loadDetail(w), 400)
})

async function loadDetail(w: { start: number; end: number }) {
    const base = baseResult.value, b = bounds.value
    if (!base || !b) return
    const seq = ++detailSeq
    const half = (w.end - w.start) / 2
    const start = Math.max(b.lo, w.start - half), end = Math.min(b.hi, w.end + half)
    const schema = field.value
    detailLoading.value = true
    try {
        const data = await getTrack(schema, sampledVehicles.value, formatLogTime(start), formatLogTime(end))
        if (seq !== detailSeq || base !== baseResult.value) return
        result.value = markRaw(mergeDetail(base, data, start, end))
        detail.value = { start, end, full: data.Vehicles.every(v => v.TotalRows <= v.Rows.length) }
    } catch (err) {
        if (seq === detailSeq) ElMessage.warning(`載入這段的完整資料失敗：${errorMessage(err)}`)
    } finally {
        if (seq === detailSeq) detailLoading.value = false
    }
}

/** 把整段資料中 start～end 的資料列換成這段的完整資料（異常組合的索引接在原本的後面） */
function mergeDetail(base: VehicleLogTrackResult, fine: VehicleLogTrackResult, start: number, end: number): VehicleLogTrackResult {
    return {
        ...base,
        Vehicles: base.Vehicles.map(track => {
            const part = fine.Vehicles.find(v => v.Name === track.Name)
            if (!part) return track
            const offset = track.AlarmSets.length
            const rows = part.Rows
                .filter(row => row[COL.T] >= start && row[COL.T] <= end)
                .map(row => {
                    if (row[COL.Alarm] < 0) return row
                    const copy = row.slice() as VehicleLogRow
                    copy[COL.Alarm] += offset
                    return copy
                })
            return {
                ...track,
                Rows: [
                    ...track.Rows.filter(row => row[COL.T] < start),
                    ...rows,
                    ...track.Rows.filter(row => row[COL.T] > end)
                ],
                AlarmSets: [...track.AlarmSets, ...part.AlarmSets],
                Alarms: { ...track.Alarms, ...part.Alarms }
            }
        })
    }
}

/** 跳到上一個／下一個警告或異常事件 */
function jumpEvent(direction: 1 | -1) {
    const list = timelineEvents.value.filter(e => e.Level >= 1)
    const target = direction > 0
        ? list.find(e => e.T > cursor.value + 1)
        : [...list].reverse().find(e => e.T < cursor.value - 1)
    if (target) {
        pause()
        seek(target.T)
    } else {
        ElMessage.info(direction > 0 ? '後面沒有警告／異常了' : '前面沒有警告／異常了')
    }
}

// ===== 地圖 =====
const trackLines = computed(() => {
    const data = result.value
    if (!data) return []
    const range = mapWindow.value
    return data.Vehicles.flatMap(v =>
        buildTrackLines(v, colorMode.value === 'vehicle' ? vehicleColors.value[v.Name] : null, range?.start, range?.end))
})

const vehicleStates = computed(() =>
    (result.value?.Vehicles || []).map(track => ({ name: track.Name, track, state: stateAt(track, cursor.value) })))

const mapModel = computed(() => ({
    // 圖資物件不變，播放時地圖只重畫車輛
    Map: layoutData.value || EMPTY_MAP,
    Vehicles: vehicleStates.value
        .filter(s => s.state && !s.state.ended)
        .map(s => {
            const st = s.state!
            return {
                id: s.name,
                x: st.x,
                y: st.y,
                theta: st.theta,
                color: colorMode.value === 'vehicle' ? vehicleColors.value[s.name] : statusColor(st.status),
                state: toMapState(st.status),
                trail: trailAt(s.track, cursor.value, TRAIL_MS, st)
            }
        })
}))

function onMapClick({ coordinate, resolution }: { coordinate: [number, number]; resolution: number }) {
    if (!result.value) return
    // 只找地圖上畫出來的那段軌跡
    const range = mapWindow.value
    const hit = nearestRow(result.value.Vehicles, coordinate[0], coordinate[1], resolution * 10, range?.start, range?.end)
    if (hit) {
        pause()
        seek(hit.row[COL.T])
    }
}

const timelineEvents = computed<TimelineEvent[]>(() => {
    const data = result.value
    if (!data) return []
    return data.Vehicles
        .flatMap(v => v.Events.map(e => ({ ...e, vehicle: v.Name })))
        .sort((a, b) => a.T - b.T)
})

/** 顯示範圍內的事件（事件已依時間排序，用二分搜尋切出來） */
const windowEvents = computed(() => {
    const list = timelineEvents.value, w = viewWindow.value
    if (!w) return list
    const firstAfter = (t: number, inclusive: boolean) => {
        let lo = 0, hi = list.length
        while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (inclusive ? list[mid].T < t : list[mid].T <= t) lo = mid + 1
            else hi = mid
        }
        return lo
    }
    return list.slice(firstAfter(w.start, true), firstAfter(w.end, false))
})

// ===== 頁面切換（離開時暫停播放，回來時重新讀取） =====
const loadedField = ref('')
watch(
    () => [field.value, props.active] as const,
    ([schema, active]) => {
        if (!active) {
            pause()
            return
        }
        if (schema === loadedField.value) {
            // 回到這一頁時重新讀取匯入狀態（可能已過午夜被刪除，或被其他人清除）
            loadSummary()
            if (layoutError.value) loadLayout()
            return
        }
        loadedField.value = schema
        resetResult()
        selectedVehicles.value = []
        summary.value = null
        loadLayout()
        loadSummary().then(() => {
            if (schema !== field.value || !summary.value?.Vehicles.length) return
            selectedVehicles.value = [summary.value.Vehicles[0].Name]
            query()
        })
    },
    { immediate: true }
)

onBeforeUnmount(pause)
</script>
<style scoped>
.troubleshoot {
    height: 100%;
    width: 100%;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    overflow: auto;
}

.ts-bar,
.ts-filter {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.ts-bar {
    justify-content: space-between;
}

.group {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.label {
    font-size: 14px;
}

.label.spacer {
    margin-left: 8px;
}

.field-select {
    width: 220px;
}

.layout-info {
    font-size: 13px;
    opacity: 0.8;
}

.layout-info.error {
    color: #F56C6C;
    opacity: 1;
}

.ts-import {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
}

.ts-import .progress {
    width: 260px;
}

.ts-import .current {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.75;
}

.failures {
    font-size: 12px;
    line-height: 1.6;
}

.ts-summary {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: 13px;
}

.ts-summary .expiry {
    color: #E6A23C;
}

.ts-summary .hint {
    opacity: 0.75;
    line-height: 1.6;
}

.vehicle-select {
    width: 260px;
}

.option-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 6px;
}

.option-sub {
    margin-left: 8px;
    font-size: 12px;
    opacity: 0.6;
}

.ts-main {
    flex: 1 0 460px;
    min-height: 460px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 400px;
    gap: 8px;
}

.ts-map {
    position: relative;
    min-height: 0;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    overflow: hidden;
}

.ts-map.dragging {
    border-color: var(--accent-color);
}

.ts-map :deep(.map-container) {
    min-height: 0;
}

.legend {
    position: absolute;
    right: 8px;
    top: 8px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    padding: 4px 8px;
    font-size: 12px;
    background: rgba(20, 24, 36, 0.72);
    color: #fff;
    border-radius: 6px;
    pointer-events: none;
}

.legend i {
    display: inline-block;
    width: 14px;
    height: 4px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: middle;
}

.legend-tip {
    opacity: 0.7;
}

.drop-mask,
.drop-hint {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    font-size: 16px;
}

.drop-mask {
    background: rgba(64, 158, 255, 0.18);
    font-size: 20px;
    font-weight: 600;
}

.drop-hint {
    opacity: 0.55;
}

.ts-side {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
}

.side-title {
    font-weight: 600;
    font-size: 14px;
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.side-time {
    font-weight: normal;
    font-size: 12px;
    opacity: 0.75;
    font-variant-numeric: tabular-nums;
}

.states {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 45%;
    overflow-y: auto;
}

.state-card {
    padding: 6px 8px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    font-size: 12px;
    line-height: 1.6;
}

.state-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
}

.dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
}

.status-chip {
    padding: 0 6px;
    border-radius: 4px;
    color: #fff;
    font-size: 11px;
    line-height: 18px;
}

.battery {
    margin-left: auto;
    opacity: 0.8;
}

.kv {
    font-variant-numeric: tabular-nums;
}

.alarm {
    color: #F56C6C;
}

.alarm.warn {
    color: #E6A23C;
}

.warn-text {
    color: #E6A23C;
}

.muted {
    opacity: 0.65;
    font-size: 12px;
}

.side-empty {
    padding: 8px 0;
}

.events {
    flex: 1;
    min-height: 200px;
}

.ts-player {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 8px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
}

.controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.controls .speed {
    width: 80px;
}

.controls .clock {
    font-variant-numeric: tabular-nums;
    font-size: 13px;
    min-width: 150px;
}

.controls .slider {
    flex: 1;
    min-width: 200px;
    margin: 0 8px;
}

.controls .range {
    font-variant-numeric: tabular-nums;
}

.controls .range.zoomed {
    color: var(--accent-color);
    opacity: 1;
}

/* 窄畫面：地圖與側欄上下排，高度依內容撐開（整頁捲動） */
@media (max-width: 1100px) {
    .ts-main {
        flex: none;
        grid-template-columns: 1fr;
        grid-template-rows: 420px auto;
    }

    .events {
        height: 360px;
        flex: none;
    }
}

.ts-player {
    flex: none;
}
</style>
