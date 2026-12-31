<template>
    <div class="pc-resource">
        <el-card class="panel" shadow="never">
            <template #header>
                <div class="card-header">
                    <div class="title">
                        <span>電腦資源統計</span>
                        <span class="sub" v-if="status">
                            {{ snapshot ? `更新時間 ${snapshot.CollectedAt}（${snapshot.Auto ? '每日自動' : '手動'}）` : '尚未更新' }}，下次自動更新 {{ status.NextRun }}
                        </span>
                    </div>
                    <div class="tools">
                        <el-select v-model="field" class="field-select" :empty-values="[null, undefined]">
                            <el-option label="全部顯示" value="" />
                            <el-option v-for="f in snapshot?.Fields ?? []" :key="f.Schema" :label="f.Schema" :value="f.Schema" />
                        </el-select>
                        <el-button type="primary" :icon="Refresh" :loading="collecting" @click="collect">重新取得</el-button>
                        <el-button :icon="Download" :disabled="!allRows.length || collecting" @click="exportCsv">匯出 CSV</el-button>
                    </div>
                </div>
            </template>

            <el-alert v-if="errorText" type="error" :closable="false" show-icon :title="errorText" />
            <div class="muted">車輛的 VMS 狀態只有可用空間，沒有總容量；離線車輛顯示的是最後一次回報的值</div>

            <div class="table-wrap">
                <el-table :data="rows" row-key="key" height="100%" size="small" v-loading="loading || collecting"
                    :empty-text="emptyText">
                    <el-table-column label="區域" prop="field" min-width="160" sortable />
                    <el-table-column label="類型" prop="kind" width="90" sortable />
                    <el-table-column label="名稱" prop="name" min-width="120" sortable :sort-method="byName" />
                    <el-table-column label="磁碟" prop="disk" width="60" />
                    <el-table-column label="可用空間 (GB)" prop="free" width="130" align="right" sortable :sort-method="byNumber('free', Number.MAX_VALUE)">
                        <template #default="{ row }">{{ formatGB(row.free) }}</template>
                    </el-table-column>
                    <el-table-column label="總容量 (GB)" prop="total" width="120" align="right" sortable :sort-method="byNumber('total', -1)">
                        <template #default="{ row }">{{ formatGB(row.total) }}</template>
                    </el-table-column>
                    <el-table-column label="使用率" prop="usage" min-width="130" sortable :sort-method="byNumber('usage', -1)">
                        <template #default="{ row }">
                            <el-progress v-if="row.usage != null" :percentage="row.usage" :stroke-width="8" />
                            <span v-else>—</span>
                        </template>
                    </el-table-column>
                    <el-table-column label="備註" prop="note" min-width="220">
                        <template #default="{ row }">
                            <span :class="row.error ? 'is-error' : 'muted'">{{ row.note }}</span>
                        </template>
                    </el-table-column>
                </el-table>
            </div>
        </el-card>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Download, Refresh } from '@element-plus/icons-vue'
import { getPcResource, refreshPcResource, type PcResourceStatus } from '@/api/pcResource'
import { errorMessage } from '@/utils/http'

const props = defineProps<{ active: boolean }>()

const PC = '派車電腦'
const AGV = 'AGV'

interface Row {
    key: string
    field: string
    kind: string
    name: string
    disk: string
    free: number | null
    total: number | null
    used: number | null
    /** 使用率 %，沒有總容量時為 null */
    usage: number | null
    /** 取不到資料的原因、車輛離線等；資料正常時為空字串 */
    note: string
    error: boolean
}

const status = ref<PcResourceStatus | null>(null)
const loading = ref(false)
const collecting = ref(false)
const errorText = ref('')
/** 表格要顯示的區域，空字串為全部顯示 */
const field = ref('')

const snapshot = computed(() => status.value?.Snapshot ?? null)
const emptyText = computed(() => {
    if (!status.value) return '尚未取得資料'
    return snapshot.value ? '沒有資料' : '程式啟動後還沒有更新過，請按「重新取得」'
})

const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, undefined, { numeric: true })
/** empty：沒有數值的列當成多少，讓找最少可用空間（遞增）、最高使用率（遞減）時這些列都排在最後 */
const byNumber = (prop: 'free' | 'total' | 'usage', empty: number) =>
    (a: Row, b: Row) => (a[prop] ?? empty) - (b[prop] ?? empty)

// 每顆硬碟、每台車一列；取不到資料的場域也留一列寫明原因，畫面與 CSV 才看得出少了哪些
const allRows = computed<Row[]>(() => {
    const list: Row[] = []
    for (const f of snapshot.value?.Fields ?? []) {
        const add = (row: Partial<Row> & Pick<Row, 'kind' | 'name' | 'note'>) => list.push({
            key: `${f.Schema}/${row.kind}/${row.name}/${row.disk ?? ''}`,
            field: f.Schema, disk: '', free: null, total: null, used: null, usage: null, error: false, ...row
        })

        if (f.DiskError || !f.Disks.length) {
            add({ kind: PC, name: f.Host, note: f.DiskError ?? 'VMS 沒有回傳硬碟資料', error: !!f.DiskError })
        }
        for (const d of f.Disks) {
            add({
                kind: PC, name: f.Host, disk: d.Label, free: d.FreeGB, total: d.TotalGB, used: d.UsedGB,
                usage: d.TotalGB > 0 ? Math.min(100, Math.max(0, Math.round(d.UsedGB / d.TotalGB * 100))) : null,
                note: ''
            })
        }

        if (f.AgvError || !f.Agvs.length) {
            add({ kind: AGV, name: '', note: f.AgvError ?? 'VMS 沒有車輛', error: !!f.AgvError })
        }
        const agvs = f.Agvs.map((a): Pick<Row, 'name' | 'free' | 'note'> => ({
            name: a.Name,
            free: a.FreeGB,
            note: a.FreeGB == null ? (a.Connected ? '車輛沒有回報硬碟空間' : '離線，沒有回報硬碟空間')
                : a.Connected ? '' : '離線，最後一次回報的值'
        }))
        agvs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        for (const a of agvs) add({ kind: AGV, ...a })
    }
    return list
})
const rows = computed(() => (field.value ? allRows.value.filter(r => r.field === field.value) : allRows.value))

const formatGB = (v: number | null) => (v == null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 1 }))

function applyStatus(value: PcResourceStatus) {
    status.value = value
    if (field.value && !value.Snapshot?.Fields.some(f => f.Schema === field.value)) field.value = ''
}

/** 讀取後端最近一次的結果 */
async function load() {
    loading.value = true
    try {
        applyStatus(await getPcResource())
        errorText.value = ''
    } catch (err) {
        errorText.value = `讀取失敗：${errorMessage(err)}`
    } finally {
        loading.value = false
    }
}

/** 請後端立即向所有場域的 VMS 重新取得 */
async function collect() {
    collecting.value = true
    try {
        applyStatus(await refreshPcResource())
        errorText.value = ''
        const failed = (snapshot.value?.Fields ?? []).filter(f => f.DiskError || f.AgvError).length
        if (failed) ElMessage.warning(`已重新取得，${failed} 個場域有資料取不到，原因見「備註」欄`)
        else ElMessage.success('已重新取得')
    } catch (err) {
        errorText.value = `重新取得失敗：${errorMessage(err)}`
    } finally {
        collecting.value = false
    }
}

/** 所有區域匯出成同一份 CSV，不受下拉選單選的區域影響 */
function exportCsv() {
    if (!snapshot.value) return
    const time = snapshot.value.CollectedAt
    const cell = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [
        ['更新時間', '區域', '類型', '名稱', '磁碟', '可用空間(GB)', '總容量(GB)', '已使用(GB)', '使用率(%)', '備註'],
        ...allRows.value.map(r => [time, r.field, r.kind, r.name, r.disk, r.free, r.total, r.used, r.usage, r.note])
    ].map(line => line.map(cell).join(','))

    // 開頭加 BOM，Excel 才會以 UTF-8 開啟
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `電腦資源統計_${time.replace(/[-:]/g, '').replace(' ', '_')}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
}

watch(() => props.active, active => { if (active && !collecting.value) load() }, { immediate: true })
</script>

<style scoped>
.pc-resource {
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

.tools {
    display: flex;
    align-items: center;
    gap: 8px;
}

.tools .el-button + .el-button {
    margin-left: 0;
}

.field-select {
    width: 200px;
}

.table-wrap {
    flex: 1;
    min-height: 240px;
}

.muted {
    font-size: 12px;
    opacity: 0.7;
}

.is-error {
    color: var(--el-color-danger);
}
</style>
