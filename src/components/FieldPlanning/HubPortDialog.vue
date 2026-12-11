<template>
    <el-dialog :model-value="modelValue" :title="title" width="540px" append-to-body :close-on-click-modal="false"
        @update:model-value="emit('update:modelValue', $event)" @open="reset" @opened="purposeInput?.focus()">
        <el-form label-width="56px" @submit.prevent="save">
            <el-form-item label="用途">
                <el-input ref="purposeInput" v-model="purpose" :maxlength="HUB_PURPOSE_MAX" show-word-limit clearable
                    placeholder="例如：監控電腦、無線 AP、往上一層的 Hub（可空白）" @keyup.enter="save" />
            </el-form-item>
            <el-form-item label="IP">
                <el-autocomplete v-model="ip" :fetch-suggestions="suggest" value-key="IP" clearable class="ip-input"
                    placeholder="選填；可輸入或從設備總表選擇" popper-class="hub-ip-suggestions" @select="selectDevice">
                    <template #default="{ item }">
                        <div class="suggestion">
                            <span class="s-ip">{{ item.IP }}</span>
                            <span class="s-names">{{ item.names }}</span>
                            <span v-if="item.assignedAt" class="s-assigned">已登記 {{ item.assignedAt }}</span>
                        </div>
                    </template>
                </el-autocomplete>
            </el-form-item>
        </el-form>

        <div v-if="matchedDevice" class="device-info">
            <span class="label">設備總表</span>
            <span>{{ deviceNames(matchedDevice) }}</span>
        </div>
        <el-alert v-if="duplicateAt" type="warning" :closable="false" show-icon
            :title="`這個 IP 已登記在 ${duplicateAt}`" />
        <div v-if="current?.Source === 'Equipment'" class="hint">
            這個 port 由設備總表帶入；只改用途仍算帶入，改了 IP 會變成手動登記。
        </div>

        <template #footer>
            <div class="footer">
                <el-button v-if="current" type="danger" plain :loading="releasing" :disabled="saving"
                    @click="release">釋放 port</el-button>
                <span class="spacer" />
                <el-button @click="emit('update:modelValue', false)">取消</el-button>
                <el-button type="primary" :loading="saving" :disabled="releasing" @click="save">
                    {{ current ? '儲存' : '登記使用中' }}
                </el-button>
            </div>
        </template>
    </el-dialog>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage, type InputInstance } from 'element-plus'
import { saveHubPort, releaseHubPort, HUB_PURPOSE_MAX, type Hub, type HubBoard, type HubDevice } from '@/api/hub'
import { errorMessage } from '@/utils/http'
import { buildDeviceMap, deviceNames, ipKey, portLabel } from './hubBoard'

const props = defineProps<{
    modelValue: boolean
    schema: string
    hub: Hub | null
    portNo: number
    board: HubBoard
}>()

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void
    (e: 'saved', board: HubBoard): void
}>()

const purposeInput = ref<InputInstance>()
const purpose = ref('')
const ip = ref('')
const saving = ref(false)
const releasing = ref(false)

const current = computed(() => props.hub?.Ports.find(port => port.PortNo === props.portNo) ?? null)
const title = computed(() => (props.hub ? portLabel(props.hub.Name, props.portNo) : 'Port'))
const devices = computed(() => buildDeviceMap(props.board))
const matchedDevice = computed(() => devices.value.get(ipKey(ip.value)) ?? null)

/** IP → 已登記的位置（不含目前這個 port） */
const assignedAt = computed(() => {
    const map = new Map<string, string>()
    props.board.Hubs.forEach(hub => hub.Ports.forEach(port => {
        const key = ipKey(port.IP)
        if (!key || (hub.Id === props.hub?.Id && port.PortNo === props.portNo) || map.has(key)) return
        map.set(key, portLabel(hub.Name, port.PortNo))
    }))
    return map
})

const duplicateAt = computed(() => assignedAt.value.get(ipKey(ip.value)) ?? '')

function reset() {
    purpose.value = current.value?.Purpose ?? ''
    ip.value = current.value?.IP ?? ''
}

interface Suggestion extends HubDevice {
    names: string
    assignedAt: string
}

/** 設備總表的網路設備：還沒登記的排前面 */
function suggest(query: string, callback: (items: Suggestion[]) => void) {
    const word = query.trim().toLowerCase()
    const items = props.board.Devices
        .map(device => ({
            ...device,
            names: deviceNames(device),
            assignedAt: assignedAt.value.get(ipKey(device.IP)) ?? ''
        }))
        .filter(item => !word || item.IP.toLowerCase().includes(word) || item.names.toLowerCase().includes(word))
        .sort((a, b) => Number(!!a.assignedAt) - Number(!!b.assignedAt))
        .slice(0, 50)
    callback(items)
}

/** 選了設備總表的設備：用途空白時帶入設備名稱 */
function selectDevice(item: Record<string, any>) {
    const device = item as Suggestion
    if (!purpose.value.trim()) {
        purpose.value = device.Items.map(i => i.Name).filter(Boolean).join('、').slice(0, HUB_PURPOSE_MAX)
    }
}

async function save() {
    if (saving.value || releasing.value || !props.schema || !props.hub) return
    saving.value = true
    try {
        const board = await saveHubPort(props.schema, props.hub.Id, props.portNo, purpose.value.trim(), ip.value.trim())
        ElMessage.success(`已登記 ${title.value}`)
        emit('saved', board)
        emit('update:modelValue', false)
    } catch (err) {
        ElMessage.error(`登記失敗：${errorMessage(err)}`)
    } finally {
        saving.value = false
    }
}

async function release() {
    if (saving.value || releasing.value || !props.schema || !props.hub) return
    releasing.value = true
    try {
        const board = await releaseHubPort(props.schema, props.hub.Id, props.portNo)
        ElMessage.success(`已釋放 ${title.value}`)
        emit('saved', board)
        emit('update:modelValue', false)
    } catch (err) {
        ElMessage.error(`釋放失敗：${errorMessage(err)}`)
    } finally {
        releasing.value = false
    }
}
</script>
<style scoped>
.ip-input {
    width: 100%;
}

.device-info {
    display: flex;
    gap: 8px;
    margin: -4px 0 12px 56px;
    font-size: 13px;
}

.device-info .label {
    flex-shrink: 0;
    color: var(--el-color-primary);
}

.hint {
    margin-top: 8px;
    font-size: 12px;
    opacity: 0.7;
}

.footer {
    display: flex;
    align-items: center;
}

.footer .spacer {
    flex: 1;
}
</style>
<style>
.hub-ip-suggestions .suggestion {
    display: flex;
    align-items: baseline;
    gap: 10px;
    line-height: 1.6;
    padding: 4px 0;
}

.hub-ip-suggestions .s-ip {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}

.hub-ip-suggestions .s-names {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    opacity: 0.7;
}

.hub-ip-suggestions .s-assigned {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--el-color-warning);
}
</style>
