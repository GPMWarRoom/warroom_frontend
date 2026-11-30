<template>
    <el-card class="panel" shadow="never">
        <template #header>
            <div class="card-header">
                <div class="title">
                    <span>設備總表</span>
                    <span class="sub">{{ list.Items.length }} 筆</span>
                </div>
                <div class="toolbar">
                    <el-input v-model="keyword" clearable :prefix-icon="Search"
                        placeholder="搜尋名稱 / IP / SECS ID" class="search" />
                    <el-radio-group v-model="categoryFilter">
                        <el-radio-button value="all">全部</el-radio-button>
                        <el-radio-button v-for="category in CATEGORIES" :key="category" :value="category">
                            {{ CATEGORY_LABELS[category] }} {{ categoryCounts[category] }}
                        </el-radio-button>
                    </el-radio-group>
                    <input ref="fileInput" type="file" accept=".json,application/json" class="file-input"
                        @change="handleFileChange" />
                    <el-button type="primary" :icon="Upload" :loading="importing" :disabled="!schema || loading"
                        @click="fileInput?.click()">匯入參數檔</el-button>
                </div>
            </div>
        </template>

        <div class="sources">
            <span class="hint">
                匯入派車系統的設備參數檔，一次一個檔案：EQConfigs.json（設備）、WIPConfigs.json（Rack）、ChargStationConfigs.json（充電站）。同類別重新匯入會取代舊資料。
            </span>
            <el-tag v-for="source in list.Sources" :key="source.Category" closable effect="plain"
                :type="CATEGORY_TAG_TYPES[source.Category]" @close="removeSource(source)">
                {{ CATEGORY_LABELS[source.Category] }} {{ source.Count }} 筆 · {{ source.FileName || '未命名檔案' }} · {{ formatTime(source.ImportedAt) }}
            </el-tag>
        </div>
        <el-alert v-if="errorText" type="error" :closable="false" show-icon :title="errorText" />

        <div class="table-wrap">
            <el-table :data="rows" height="100%" size="small" v-loading="loading" :empty-text="emptyText">
                <el-table-column label="類別" width="90">
                    <template #default="{ row }">
                        <el-tag size="small" :type="CATEGORY_TAG_TYPES[row.Category as EquipmentCategory]">
                            {{ CATEGORY_LABELS[row.Category as EquipmentCategory] }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="設備名稱" prop="Name" min-width="180" sortable />
                <el-table-column label="IP Address" prop="IP" min-width="150" sortable :sort-method="compareIp">
                    <template #default="{ row }">
                        <span v-if="row.IP">{{ row.IP }}</span>
                        <span v-else class="muted">—</span>
                    </template>
                </el-table-column>
                <el-table-column label="SECS ID" prop="DeviceID" min-width="160" sortable>
                    <template #default="{ row }">
                        <span v-if="row.DeviceID">{{ row.DeviceID }}</span>
                        <span v-else class="muted">—</span>
                        <span v-if="row.DeviceMultiID?.length" class="muted"> · {{ row.DeviceMultiID.join('、') }}</span>
                    </template>
                </el-table-column>
                <el-table-column label="通訊方式" prop="ConnMethodName" min-width="180" sortable>
                    <template #default="{ row }">
                        <span v-if="row.ConnMethodName">{{ row.ConnMethodName }}</span>
                        <span v-else class="muted">—</span>
                        <span v-if="connDetail(row)" class="muted"> · {{ connDetail(row) }}</span>
                    </template>
                </el-table-column>
            </el-table>
        </div>
    </el-card>
</template>
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Upload } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import {
    getEquipmentList, importEquipmentList, removeEquipmentCategory,
    type EquipmentCategory, type EquipmentList, type EquipmentListItem, type EquipmentListSource
} from '@/api/equipmentList'
import { CATEGORIES, CATEGORY_LABELS, isSerialConnMethod, parseEquipmentConfig } from './equipmentConfig'

const props = defineProps<{
    schema: string
    /** 場域顯示名稱（確認訊息用） */
    schemaLabel: string
    /** 頁籤顯示中才向後端取資料 */
    active: boolean
}>()

const CATEGORY_TAG_TYPES: Record<EquipmentCategory, 'primary' | 'warning' | 'danger'> = {
    EQ: 'primary',
    Rack: 'warning',
    Charge: 'danger'
}

const emptyList = (schema = ''): EquipmentList => ({ Schema: schema, Sources: [], Items: [] })
const list = ref<EquipmentList>(emptyList())
const loadedSchema = ref<string | null>(null)
const loading = ref(false)
const importing = ref(false)
const errorText = ref('')
const keyword = ref('')
const categoryFilter = ref<'all' | EquipmentCategory>('all')
const fileInput = ref<HTMLInputElement>()
let loadSeq = 0

const errorMessage = (err: any) => err?.response?.data?.message || err?.message || '未知錯誤'

async function load(schema: string) {
    const seq = ++loadSeq
    loadedSchema.value = schema
    list.value = emptyList(schema)
    errorText.value = ''
    if (!schema) return
    loading.value = true
    try {
        const result = await getEquipmentList(schema)
        if (seq === loadSeq) list.value = result
    } catch (err) {
        if (seq !== loadSeq) return
        errorText.value = `讀取設備總表失敗：${errorMessage(err)}`
        loadedSchema.value = null // 下次切回來重試
    } finally {
        if (seq === loadSeq) loading.value = false
    }
}

watch(
    () => [props.schema, props.active] as const,
    ([schema, active]) => {
        if (active && schema !== loadedSchema.value) load(schema)
    },
    { immediate: true }
)

const categoryCounts = computed(() => {
    const counts: Record<EquipmentCategory, number> = { EQ: 0, Rack: 0, Charge: 0 }
    list.value.Items.forEach(item => { if (item.Category in counts) counts[item.Category]++ })
    return counts
})

const rows = computed(() => {
    const word = keyword.value.trim().toLowerCase()
    return list.value.Items.filter(item => {
        if (categoryFilter.value !== 'all' && item.Category !== categoryFilter.value) return false
        if (!word) return true
        return [item.Name, item.IP, item.DeviceID, item.ConnMethodName, ...(item.DeviceMultiID || [])]
            .some(text => String(text ?? '').toLowerCase().includes(word))
    })
})

const emptyText = computed(() => {
    if (!props.schema) return '請先選擇場域'
    if (!list.value.Items.length) return '尚未匯入設備參數檔'
    return '沒有符合條件的設備'
})

/** 通訊方式後面的補充：序列埠顯示 COM，網路顯示 Port */
const connDetail = (row: EquipmentListItem) => {
    if (isSerialConnMethod(row.ConnMethodName)) return row.ComPort
    return row.Port != null ? `Port ${row.Port}` : ''
}

/** IP 依數字大小排序（192.168.0.9 排在 192.168.0.10 前面） */
const ipKey = (ip: string) => (ip || '').split('.').map(part => part.padStart(3, '0')).join('.')
const compareIp = (a: EquipmentListItem, b: EquipmentListItem) => ipKey(a.IP).localeCompare(ipKey(b.IP))

const formatTime = (time: string) => (time ? dayjs(time).format('YYYY-MM-DD HH:mm') : '')

async function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = '' // 同一個檔案再選一次也要觸發
    if (!file || !props.schema) return
    const schema = props.schema

    let parsed
    try {
        parsed = parseEquipmentConfig(await file.text(), file.name)
    } catch (err) {
        ElMessage.error(`${file.name}：${errorMessage(err)}`)
        return
    }

    const label = CATEGORY_LABELS[parsed.category]
    const existing = list.value.Sources.find(source => source.Category === parsed.category)
    const replaceText = existing
        ? `，會取代目前的 ${existing.Count} 筆${label}資料（${existing.FileName || '未命名檔案'}）`
        : ''
    try {
        await ElMessageBox.confirm(
            `「${file.name}」判斷為${label}參數檔，共 ${parsed.items.length} 筆。要匯入到場域 ${props.schemaLabel}${replaceText}？`,
            '匯入設備參數檔',
            { type: 'warning', confirmButtonText: '匯入', cancelButtonText: '取消' }
        )
    } catch {
        return
    }

    importing.value = true
    try {
        const result = await importEquipmentList(schema, parsed.category, file.name, parsed.items)
        if (props.schema === schema) list.value = result
        ElMessage.success(`已匯入${label} ${parsed.items.length} 筆`)
    } catch (err) {
        ElMessage.error(`匯入失敗：${errorMessage(err)}`)
    } finally {
        importing.value = false
    }
}

async function removeSource(source: EquipmentListSource) {
    const label = CATEGORY_LABELS[source.Category]
    const schema = props.schema
    try {
        await ElMessageBox.confirm(
            `要從場域 ${props.schemaLabel} 的設備總表移除 ${source.Count} 筆${label}資料（${source.FileName || '未命名檔案'}）？`,
            '移除資料',
            { type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消' }
        )
    } catch {
        return
    }
    try {
        const result = await removeEquipmentCategory(schema, source.Category)
        if (props.schema === schema) list.value = result
        ElMessage.success(`已移除${label}資料`)
    } catch (err) {
        ElMessage.error(`移除失敗：${errorMessage(err)}`)
    }
}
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
    gap: 8px;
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

.toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.toolbar .search {
    width: 220px;
}

.file-input {
    display: none;
}

.sources {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12px;
}

.sources .hint {
    opacity: 0.7;
    margin-right: 4px;
}

.table-wrap {
    flex: 1;
    min-height: 0;
}

.muted {
    opacity: 0.6;
}
</style>
