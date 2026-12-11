<template>
    <el-card class="panel" shadow="never">
        <template #header>
            <div class="card-header">
                <div class="title">
                    <span>網路 Hub</span>
                    <span class="sub">{{ board.PortsPerHub }} port 無網管</span>
                </div>
                <div class="toolbar">
                    <span class="count-label">Hub 台數</span>
                    <el-input-number v-model="countInput" :min="0" :max="board.MaxHubs" :step="1" step-strictly
                        :disabled="!schema || loading || busy" class="count-input" @change="changeCount" />
                    <el-button :icon="Picture" :loading="exporting" :disabled="!schema || loading || !board.Hubs.length"
                        @click="exportImage">匯出圖片</el-button>
                    <el-button type="primary" :icon="Connection" :disabled="!schema || loading || busy"
                        @click="openSync">從設備總表帶入</el-button>
                </div>
            </div>
        </template>

        <div class="summary">
            <div class="stat main" :class="{ danger: board.Hubs.length > 0 && freePorts === 0 }">
                <span class="value">{{ freePorts }}</span>
                <span class="label">剩餘 port</span>
            </div>
            <div class="stat">
                <span class="value">{{ usedPorts }}<small> / {{ totalPorts }}</small></span>
                <span class="label">使用中 / 總 port</span>
            </div>
            <div class="stat">
                <span class="value">{{ board.Hubs.length }}</span>
                <span class="label">Hub 台數</span>
            </div>
            <div class="stat">
                <span class="value">{{ board.Devices.length }}</span>
                <span class="label">設備總表網路設備（IP）</span>
            </div>
            <div class="notes">
                <div v-if="pendingDevices.length" class="pending">
                    設備總表有 {{ pendingDevices.length }} 個 IP 還沒登記到 Hub
                    <span v-if="freePorts - pendingDevices.length >= 0">，帶入後剩 {{ freePorts - pendingDevices.length }} 個 port</span>
                    <span v-else>，還差 {{ pendingDevices.length - freePorts }} 個 port</span>
                    <el-button link type="primary" :disabled="busy" @click="openSync">帶入</el-button>
                </div>
                <div v-if="stalePorts.length" class="stale-note">
                    {{ stalePorts.length }} 個由設備總表帶入的 port，設備總表已經沒有它的 IP
                </div>
                <div class="legend">
                    <span><i class="dot equipment" />設備總表帶入</span>
                    <span><i class="dot manual" />手動登記</span>
                    <span><i class="dot stale" />設備總表已無此 IP</span>
                    <span><i class="dot free" />空</span>
                    <span class="muted">點 port 可登記用途；port 編號不必與實際接線相同</span>
                </div>
            </div>
        </div>
        <el-alert v-if="errorText" type="error" :closable="false" show-icon :title="errorText" />

        <div class="hub-scroll" v-loading="loading">
            <el-empty v-if="!schema" description="請先選擇場域" />
            <el-empty v-else-if="!loading && !board.Hubs.length && !errorText" description="這個場域還沒有 Hub">
                <el-button type="primary" :icon="Plus" :disabled="busy" @click="changeCount(1)">新增一台 Hub</el-button>
                <el-button v-if="board.Devices.length" :icon="Connection" :disabled="busy" @click="openSync">
                    從設備總表帶入
                </el-button>
            </el-empty>
            <div v-else class="hub-grid">
                <div v-for="hub in board.Hubs" :key="hub.Id" class="hub-card">
                    <div class="hub-head">
                        <div class="hub-name">
                            <span class="name">{{ hub.Name }}</span>
                            <span v-if="hub.Location" class="location">{{ hub.Location }}</span>
                        </div>
                        <el-tag :type="hubFree(hub) ? 'success' : 'danger'" effect="plain" round>
                            剩 {{ hubFree(hub) }} / {{ board.PortsPerHub }}
                        </el-tag>
                        <el-dropdown trigger="click" @command="(command: string) => hubCommand(hub, command)">
                            <el-button link :icon="MoreFilled" :disabled="busy" />
                            <template #dropdown>
                                <el-dropdown-menu>
                                    <el-dropdown-item command="edit" :icon="Edit">名稱與安裝位置</el-dropdown-item>
                                    <el-dropdown-item command="delete" :icon="Delete" divided>刪除這台 Hub</el-dropdown-item>
                                </el-dropdown-menu>
                            </template>
                        </el-dropdown>
                    </div>

                    <div class="faceplate-scroll">
                        <div class="faceplate">
                            <button v-for="(port, index) in hubSlots.get(hub.Id)" :key="index" type="button" class="port"
                                :class="portClass(port)" :title="portTitle(port, index + 1)" @click="openPort(hub, index + 1)">
                                <div class="port-top">
                                    <span class="no">{{ index + 1 }}</span>
                                    <i class="led" />
                                </div>
                                <template v-if="port">
                                    <div class="purpose" :class="{ empty: !port.Purpose }">{{ port.Purpose || '使用中' }}</div>
                                    <div class="ip">{{ port.IP }}</div>
                                </template>
                                <div v-else class="free-text">空</div>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <HubPortDialog v-model="portDialog.visible" :schema="schema" :hub="portDialog.hub" :portNo="portDialog.portNo"
            :board="board" @saved="applyBoard" />
        <HubEditDialog v-model="editDialog.visible" :schema="schema" :hub="editDialog.hub" @saved="applyBoard" />

        <el-dialog v-model="syncDialog.visible" title="從設備總表帶入" width="560px" append-to-body
            :close-on-click-modal="false">
            <div class="sync-body">
                <p>
                    設備總表中有 IP、且不是走序列埠（MODBUS_RTU／SERIAL_PORT）的設備共 {{ board.Devices.length }} 個 IP，
                    同一個 IP 只算一個 port。還沒登記在任何 port 的 IP 會依序放進空的 port。
                </p>
                <div class="sync-section">
                    <div class="sync-title">要登記的 IP：{{ pendingDevices.length }} 個</div>
                    <ul v-if="pendingDevices.length" class="sync-list">
                        <li v-for="device in pendingDevices" :key="device.IP">
                            <span class="ip">{{ device.IP }}</span>
                            <span class="muted">{{ deviceNames(device) }}</span>
                        </li>
                    </ul>
                </div>
                <div v-if="stalePorts.length" class="sync-section">
                    <el-checkbox v-model="syncDialog.removeStale">
                        釋放 {{ stalePorts.length }} 個設備總表已經沒有的 port（只限由設備總表帶入的）
                    </el-checkbox>
                    <ul class="sync-list">
                        <li v-for="item in stalePorts" :key="`${item.hub.Id}-${item.port.PortNo}`">
                            <span>{{ portLabel(item.hub.Name, item.port.PortNo) }}</span>
                            <span class="muted">{{ item.port.Purpose }} {{ item.port.IP }}</span>
                        </li>
                    </ul>
                </div>
                <div v-if="syncShortage > 0" class="sync-section">
                    <el-checkbox v-model="syncDialog.addHubs" :disabled="syncHubsToAdd === 0">
                        空的 port 不夠（還差 {{ syncShortage }} 個），自動增加 {{ syncHubsToAdd }} 台 Hub
                    </el-checkbox>
                    <div v-if="!syncDialog.addHubs || syncUnassigned > 0" class="warn">
                        有 {{ syncUnassigned }} 個 IP 會因為沒有空的 port 而沒有登記
                    </div>
                </div>
                <div class="sync-result">帶入後剩 <b>{{ syncFreeAfter }}</b> 個 port</div>
            </div>
            <template #footer>
                <el-button @click="syncDialog.visible = false">取消</el-button>
                <el-button type="primary" :loading="syncDialog.running" @click="runSync">帶入</el-button>
            </template>
        </el-dialog>
    </el-card>
</template>
<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Connection, Plus, MoreFilled, Edit, Delete, Picture } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import {
    getHubBoard, setHubCount, deleteHub, syncHubEquipment,
    type Hub, type HubBoard, type HubPort
} from '@/api/hub'
import { errorMessage } from '@/utils/http'
import { downloadBlob, safeFileName } from '@/utils/canvas'
import { renderHubBoardImage } from './hubImage'
import HubPortDialog from './HubPortDialog.vue'
import HubEditDialog from './HubEditDialog.vue'
import { buildDeviceMap, deviceNames, ipKey, portLabel, portState, PORT_STATE_LABELS } from './hubBoard'

const props = defineProps<{
    schema: string
    /** 場域顯示名稱（確認訊息、匯出圖片用） */
    schemaLabel: string
    /** 頁籤顯示中才向後端取資料 */
    active: boolean
}>()

const emptyBoard = (schema = ''): HubBoard => ({ Schema: schema, PortsPerHub: 16, MaxHubs: 100, Hubs: [], Devices: [] })
const board = ref<HubBoard>(emptyBoard())
const loading = ref(false)
/** 台數調整、刪除 Hub、帶入進行中 */
const busy = ref(false)
const errorText = ref('')
const countInput = ref(0)
let loadSeq = 0

async function load(schema: string) {
    const seq = ++loadSeq
    errorText.value = ''
    if (!schema) {
        board.value = emptyBoard()
        loading.value = false
        return
    }
    // 換場域時先清空；同一個場域重新整理時保留畫面
    if (board.value.Schema !== schema) board.value = emptyBoard(schema)
    loading.value = true
    try {
        const result = await getHubBoard(schema)
        if (seq === loadSeq) board.value = result
    } catch (err) {
        if (seq === loadSeq) errorText.value = `讀取 Hub 失敗：${errorMessage(err)}`
    } finally {
        if (seq === loadSeq) loading.value = false
    }
}

// 每次切到這個畫面都重新取：設備總表可能在另一個畫面重新匯入過
watch(
    () => [props.schema, props.active] as const,
    ([schema, active]) => {
        if (active) load(schema)
    },
    { immediate: true }
)

/** 異動成功後套用後端回傳的整份資料（場域已經切換就不套用） */
function applyBoard(next: HubBoard) {
    if (next.Schema === props.schema) {
        loadSeq++ // 讓進行中的讀取結果作廢
        loading.value = false
        board.value = next
    }
}

watch(() => board.value.Hubs.length, count => (countInput.value = count), { immediate: true })

const devices = computed(() => buildDeviceMap(board.value))
const totalPorts = computed(() => board.value.Hubs.length * board.value.PortsPerHub)
const usedPorts = computed(() => board.value.Hubs.reduce((sum, hub) => sum + hub.Ports.length, 0))
const freePorts = computed(() => totalPorts.value - usedPorts.value)
const hubFree = (hub: Hub) => board.value.PortsPerHub - hub.Ports.length

/** 任何 port 有登記的 IP */
const registeredIps = computed(() => {
    const set = new Set<string>()
    board.value.Hubs.forEach(hub => hub.Ports.forEach(port => { if (ipKey(port.IP)) set.add(ipKey(port.IP)) }))
    return set
})

/** 設備總表中還沒登記的 IP */
const pendingDevices = computed(() => board.value.Devices.filter(device => !registeredIps.value.has(ipKey(device.IP))))

/** 由設備總表帶入、但設備總表已經沒有它的 IP */
const stalePorts = computed(() => board.value.Hubs.flatMap(hub =>
    hub.Ports.filter(port => portState(port, devices.value) === 'stale').map(port => ({ hub, port }))))

/** 每台 Hub 依 port 編號排好的 port（空的為 null） */
const hubSlots = computed(() => new Map(board.value.Hubs.map(hub => {
    const slots: (HubPort | null)[] = Array.from({ length: board.value.PortsPerHub }, () => null)
    hub.Ports.forEach(port => {
        if (port.PortNo >= 1 && port.PortNo <= slots.length) slots[port.PortNo - 1] = port
    })
    return [hub.Id, slots] as const
})))

function portClass(port: HubPort | null) {
    return port ? ['used', portState(port, devices.value)] : ['free']
}

function portTitle(port: HubPort | null, no: number) {
    if (!port) return `Port ${no}：空，點一下登記用途`
    const lines = [`Port ${no}：${port.Purpose || '使用中（未填用途）'}`]
    if (port.IP) lines.push(`IP ${port.IP}`)
    const device = devices.value.get(ipKey(port.IP))
    if (device) lines.push(`設備總表：${deviceNames(device)}`)
    lines.push(PORT_STATE_LABELS[portState(port, devices.value)])
    return lines.join('\n')
}

// ---- port 登記 ----
const portDialog = reactive({ visible: false, hub: null as Hub | null, portNo: 1 })

function openPort(hub: Hub, portNo: number) {
    if (busy.value) return
    portDialog.hub = hub
    portDialog.portNo = portNo
    portDialog.visible = true
}

// ---- Hub 台數、名稱、刪除 ----
const editDialog = reactive({ visible: false, hub: null as Hub | null })

const usedText = (hubs: Hub[]) => {
    const used = hubs.reduce((sum, hub) => sum + hub.Ports.length, 0)
    return used ? `，其中 ${used} 個使用中 port 的登記會一併刪除` : ''
}

async function changeCount(value: number | undefined | null) {
    const schema = props.schema
    const current = board.value.Hubs.length
    const target = value == null || !Number.isFinite(value) ? current : Math.min(Math.max(Math.trunc(value), 0), board.value.MaxHubs)
    if (!schema || target === current || busy.value) {
        countInput.value = current
        return
    }

    if (target < current) {
        const removed = board.value.Hubs.slice(target)
        if (removed.some(hub => hub.Ports.length)) {
            try {
                await ElMessageBox.confirm(
                    `Hub 改為 ${target} 台，會刪除 ${removed.map(hub => hub.Name).join('、')}${usedText(removed)}。`,
                    '減少 Hub',
                    { type: 'warning', confirmButtonText: '刪除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' }
                )
            } catch {
                countInput.value = current
                return
            }
        }
    }

    busy.value = true
    try {
        applyBoard(await setHubCount(schema, target))
    } catch (err) {
        ElMessage.error(`調整 Hub 台數失敗：${errorMessage(err)}`)
        countInput.value = board.value.Hubs.length
    } finally {
        busy.value = false
    }
}

async function hubCommand(hub: Hub, command: string) {
    if (command === 'edit') {
        editDialog.hub = hub
        editDialog.visible = true
        return
    }
    if (command !== 'delete' || !props.schema) return
    const schema = props.schema
    try {
        await ElMessageBox.confirm(
            `要刪除 ${hub.Name}${usedText([hub])}？`,
            '刪除 Hub',
            { type: 'warning', confirmButtonText: '刪除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' }
        )
    } catch {
        return
    }
    busy.value = true
    try {
        applyBoard(await deleteHub(schema, hub.Id))
        ElMessage.success(`已刪除 ${hub.Name}`)
    } catch (err) {
        ElMessage.error(`刪除失敗：${errorMessage(err)}`)
    } finally {
        busy.value = false
    }
}

// ---- 匯出圖片：所有 Hub 畫在同一張 PNG ----
const exporting = ref(false)

async function exportImage() {
    if (!board.value.Hubs.length) return
    exporting.value = true
    try {
        const now = dayjs()
        const blob = await renderHubBoardImage(board.value, {
            title: `${props.schemaLabel} 網路 Hub`,
            subtitle: `匯出時間 ${now.format('YYYY-MM-DD HH:mm')}`
        })
        downloadBlob(blob, `${safeFileName(props.schemaLabel)}_網路Hub_${now.format('YYYYMMDD')}.png`)
    } catch (err) {
        ElMessage.error(`匯出圖片失敗：${errorMessage(err)}`)
    } finally {
        exporting.value = false
    }
}

// ---- 從設備總表帶入 ----
const syncDialog = reactive({ visible: false, removeStale: true, addHubs: true, running: false })

const syncFreeBefore = computed(() => freePorts.value + (syncDialog.removeStale ? stalePorts.value.length : 0))
const syncShortage = computed(() => Math.max(0, pendingDevices.value.length - syncFreeBefore.value))
const syncHubsToAdd = computed(() => Math.min(
    Math.ceil(syncShortage.value / board.value.PortsPerHub),
    board.value.MaxHubs - board.value.Hubs.length))
const syncCapacity = computed(() =>
    syncFreeBefore.value + (syncDialog.addHubs ? syncHubsToAdd.value * board.value.PortsPerHub : 0))
const syncUnassigned = computed(() => Math.max(0, pendingDevices.value.length - syncCapacity.value))
const syncFreeAfter = computed(() => syncCapacity.value - (pendingDevices.value.length - syncUnassigned.value))

function openSync() {
    if (!props.schema || busy.value) return
    if (!board.value.Devices.length) {
        ElMessage.info('設備總表沒有需要網路 port 的設備（有 IP、不是走序列埠）；請先在「設備總表」匯入參數檔')
        return
    }
    if (!pendingDevices.value.length && !stalePorts.value.length) {
        ElMessage.info(`設備總表的 ${board.value.Devices.length} 個 IP 都已登記在 Hub`)
        return
    }
    syncDialog.removeStale = true
    syncDialog.addHubs = true
    syncDialog.visible = true
}

async function runSync() {
    if (!props.schema || syncDialog.running) return
    const schema = props.schema
    syncDialog.running = true
    busy.value = true
    try {
        const result = await syncHubEquipment(schema, { RemoveStale: syncDialog.removeStale, AddHubs: syncDialog.addHubs })
        applyBoard(result.Board)
        syncDialog.visible = false
        const parts = [`登記 ${result.Added} 個 port`]
        if (result.Removed) parts.push(`釋放 ${result.Removed} 個`)
        if (result.HubsAdded) parts.push(`增加 ${result.HubsAdded} 台 Hub`)
        if (result.Unassigned) {
            ElMessage.warning(`已帶入：${parts.join('、')}；${result.Unassigned} 個 IP 沒有空的 port 可登記`)
        } else {
            ElMessage.success(`已帶入：${parts.join('、')}`)
        }
    } catch (err) {
        ElMessage.error(`帶入失敗：${errorMessage(err)}`)
    } finally {
        syncDialog.running = false
        busy.value = false
    }
}

// 換場域時關掉開著的對話框
watch(() => props.schema, () => {
    portDialog.visible = false
    editDialog.visible = false
    syncDialog.visible = false
})
</script>
<style scoped>
.panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.panel :deep(.el-card__body) {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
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
}

.title .sub {
    font-size: 12px;
    font-weight: normal;
    opacity: 0.7;
}

.toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.count-label {
    font-size: 14px;
}

.count-input {
    width: 130px;
}

/* ---- 摘要 ---- */
.summary {
    display: flex;
    align-items: stretch;
    flex-wrap: wrap;
    gap: 10px;
}

.stat {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 110px;
    padding: 8px 14px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--el-fill-color-extra-light);
}

.stat .value {
    font-size: 22px;
    font-weight: 600;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
}

.stat .value small {
    font-size: 13px;
    font-weight: normal;
    opacity: 0.7;
}

.stat .label {
    font-size: 12px;
    opacity: 0.7;
}

.stat.main {
    border-color: var(--el-color-success);
}

.stat.main .value {
    font-size: 28px;
    color: var(--el-color-success);
}

.stat.main.danger {
    border-color: var(--el-color-danger);
}

.stat.main.danger .value {
    color: var(--el-color-danger);
}

.notes {
    flex: 1;
    min-width: 260px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    font-size: 13px;
}

.pending {
    color: var(--el-color-warning);
}

.stale-note {
    color: var(--el-color-danger);
}

.legend {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 14px;
    font-size: 12px;
}

.legend > span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

/* port 狀態色 */
.equipment {
    --state-color: var(--el-color-primary);
}

.manual {
    --state-color: var(--el-color-success);
}

.stale {
    --state-color: var(--el-color-danger);
}

.dot {
    display: inline-block;
    flex-shrink: 0;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--state-color, transparent);
}

.dot.free {
    border: 1px solid var(--border-strong);
}

/* ---- Hub 卡片 ---- */
.hub-scroll {
    flex: 1;
    min-height: 120px;
    overflow: auto;
}

.hub-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.hub-card {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--card-border-color);
    border-radius: var(--radius-control);
    background: var(--el-fill-color-extra-light);
}

.hub-head {
    display: flex;
    align-items: center;
    gap: 10px;
}

.hub-name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.hub-name .name {
    font-weight: 600;
}

.hub-name .location {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    opacity: 0.7;
}

/* 畫面太窄時，port 面板可左右滑動 */
.faceplate-scroll {
    overflow-x: auto;
}

.faceplate {
    display: grid;
    grid-template-columns: repeat(8, minmax(108px, 1fr));
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--map-bg);
}

.port {
    min-width: 0;
    height: 80px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 3px;
    padding: 6px 8px;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
    color: var(--text-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.15s, background-color 0.15s;
}

.port:hover {
    border-color: var(--el-color-primary);
}

.port.used {
    border-color: var(--state-color);
    background: color-mix(in srgb, var(--state-color) 20%, transparent);
    color: var(--text-color);
}

.port-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.port .no {
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
}

.port .led {
    width: 14px;
    height: 4px;
    border-radius: 2px;
    background: var(--border-strong);
}

.port.used .led {
    background: var(--state-color);
    box-shadow: 0 0 6px var(--state-color);
}

.port .purpose {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.35;
    word-break: break-all;
}

.port .purpose.empty {
    opacity: 0.6;
}

.port .ip {
    margin-top: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    opacity: 0.7;
}

.port .free-text {
    margin: auto 0;
    font-size: 12px;
    text-align: center;
    opacity: 0.5;
}

.muted {
    opacity: 0.6;
}

/* ---- 帶入對話框 ---- */
.sync-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    font-size: 13px;
}

.sync-body p {
    margin: 0;
    line-height: 1.6;
}

.sync-title {
    margin-bottom: 4px;
}

.sync-list {
    max-height: 160px;
    overflow: auto;
    margin: 4px 0 0;
    padding: 6px 10px;
    list-style: none;
    border: 1px solid var(--border-color);
    border-radius: 8px;
}

.sync-list li {
    display: flex;
    gap: 10px;
    line-height: 1.7;
}

.sync-list .ip {
    flex-shrink: 0;
    min-width: 110px;
    font-variant-numeric: tabular-nums;
}

.warn {
    margin-top: 4px;
    color: var(--el-color-warning);
}

.sync-result b {
    font-size: 16px;
    color: var(--el-color-success);
}
</style>
