<template>
    <el-dialog :model-value="modelValue" :title="`清除舊資料：${database}`" width="1000px" top="5vh"
        :close-on-click-modal="false" @update:model-value="close" @open="reset">
        <div class="purge">
            <p class="intro">
                針對整個資料庫（所有 schema），刪除選定月份 1 日 00:00 之前的資料。各 schema 同名的資料表合成一列，一起刪除。
            </p>

            <div class="month-row">
                <span>刪除</span>
                <el-date-picker v-model="month" type="month" value-format="YYYY-MM" format="YYYY 年 MM 月"
                    :clearable="false" :disabled-date="isFutureMonth" :disabled="previewing" class="month-picker" />
                <span>之前的資料</span>
                <span class="cutoff">（{{ cutoffLabel }} 以前，不含 {{ monthLabel }}）</span>
                <el-button type="primary" :loading="previewing" @click="runPreview">
                    {{ preview ? '重新統計' : '統計要刪除的筆數' }}
                </el-button>
            </div>

            <el-alert v-if="!lastExport" type="warning" show-icon :closable="false"
                title="這個資料庫還沒有匯出檔。刪除無法復原，建議先在資料庫那一列按「匯出」備份。" />
            <div v-else class="muted">最近一次匯出：{{ lastExport.Name }}（{{ formatTime(lastExport.CreatedAt) }}）</div>

            <div v-if="previewing" class="hint">每張資料表都要掃一遍，資料量大時要幾分鐘，請稍候…</div>
            <el-alert v-if="errorText" type="error" show-icon :closable="false" :title="errorText" />

            <template v-if="preview">
                <div class="summary">
                    勾選 {{ checkedRows.length }} 種資料表（{{ checkedTableCount }} 張），共會刪除
                    <b>{{ totalRows.toLocaleString() }}</b> 筆
                </div>
                <el-table :data="rows" size="small" height="340" row-key="name" :row-class-name="rowClass">
                    <el-table-column width="44" align="center">
                        <template #header>
                            <el-checkbox :model-value="allChecked" :indeterminate="someChecked"
                                @update:model-value="toggleAll(!!$event)" />
                        </template>
                        <template #default="{ row }">
                            <el-checkbox v-model="row.checked" />
                        </template>
                    </el-table-column>
                    <el-table-column label="資料表" min-width="220">
                        <template #default="{ row }">
                            <span class="name-cell" :title="row.tables.join('\n')">
                                <span class="name">{{ row.name }}</span>
                                <el-tag v-if="row.isState" size="small" type="warning" effect="plain">狀態表</el-tag>
                                <span class="muted">{{ row.tables.length }} 張</span>
                            </span>
                        </template>
                    </el-table-column>
                    <el-table-column label="依此時間欄位判斷" width="260">
                        <template #default="{ row }">
                            <el-select v-model="row.column" size="small">
                                <el-option v-for="c in row.columns" :key="c.Name" :value="c.Name"
                                    :label="`${c.Name}（${c.Rows.toLocaleString()} 筆）`" />
                            </el-select>
                        </template>
                    </el-table-column>
                    <el-table-column label="會刪除" width="110" align="right">
                        <template #default="{ row }">
                            <b v-if="rowsOf(row) > 0">{{ rowsOf(row).toLocaleString() }}</b>
                            <span v-else class="muted">0</span>
                        </template>
                    </el-table-column>
                    <el-table-column label="目前筆數" width="110" align="right">
                        <template #default="{ row }">{{ row.totalRows.toLocaleString() }}</template>
                    </el-table-column>
                    <el-table-column label="說明" min-width="170">
                        <template #default="{ row }">
                            <span v-if="row.errors.length" class="error" :title="row.errors.join('\n')">
                                {{ row.errors.length }} 張統計失敗：{{ row.errors[0] }}
                            </span>
                            <span v-else-if="row.isState" class="muted">每列是一台設備或一筆設定，預設不刪</span>
                        </template>
                    </el-table-column>
                </el-table>

                <div v-if="preview.SkippedTables.length" class="muted">
                    沒有時間欄位、不會處理：{{ preview.SkippedTables.join('、') }}
                </div>
                <ul class="notes">
                    <li>時間早於 {{ preview.Floor.slice(0, 4) }} 年的值（例如尚未完成時的預設值 0001-01-01）不會刪除，所以依完成或結束時間判斷時，未完成的資料會保留。</li>
                    <li>分小批刪除，只鎖要刪的舊資料，派車系統照常寫入。刪除期間該區域會一直收到資料變動通知，總覽卡片可能顯示「運作中」。</li>
                    <li>刪除後資料檔不會變小，空出來的空間會給之後的新資料重複使用。</li>
                    <li class="danger">刪除無法復原。</li>
                </ul>
            </template>
        </div>

        <template #footer>
            <div class="footer">
                <span v-if="busy" class="muted">已有匯出或清除工作進行中，完成後才能開始</span>
                <el-input v-model="confirmText" :placeholder="`輸入「${database}」確認刪除`" :disabled="!canStart"
                    class="confirm-input" />
                <el-button @click="close">取消</el-button>
                <el-button type="danger" :disabled="!canStart || confirmText !== database" :loading="starting"
                    @click="start">開始刪除</el-button>
            </div>
        </template>
    </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import dayjs from 'dayjs'
import { previewPurge, startPurge } from '@api/database'
import type { DatabaseExportFile, DatabaseJob, PurgeColumnOption, PurgePreview } from '@api/database'
import { errorMessage } from '@/utils/http'

const props = defineProps<{
    modelValue: boolean
    database: string
    /** 已有匯出或清除工作進行中 */
    busy: boolean
    /** 這個資料庫最近一次的匯出檔，沒有時提醒先備份 */
    lastExport: DatabaseExportFile | null
}>()

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void
    (e: 'started', job: DatabaseJob): void
}>()

interface Row {
    name: string
    tables: string[]
    isState: boolean
    totalRows: number
    columns: PurgeColumnOption[]
    column: string
    checked: boolean
    errors: string[]
}

const month = ref(defaultMonth())
const preview = ref<PurgePreview | null>(null)
const rows = ref<Row[]>([])
const previewing = ref(false)
const starting = ref(false)
const errorText = ref('')
const confirmText = ref('')
let previewAbort: AbortController | null = null

/** 預設保留最近一年：一年前那個月 1 日之前的資料 */
function defaultMonth(): string {
    return dayjs().startOf('month').subtract(12, 'month').format('YYYY-MM')
}

const monthLabel = computed(() => dayjs(`${month.value}-01`).format('YYYY 年 M 月'))
const cutoffLabel = computed(() => dayjs(`${month.value}-01`).format('YYYY-MM-DD 00:00'))

function isFutureMonth(date: Date): boolean {
    return dayjs(date).isAfter(dayjs().startOf('month'), 'month')
}

function reset() {
    month.value = defaultMonth()
    clearPreview()
}

function clearPreview() {
    previewAbort?.abort()
    previewAbort = null
    preview.value = null
    rows.value = []
    errorText.value = ''
    confirmText.value = ''
}

// 換月份後原本的統計就不準了，要重新統計才能刪
watch(month, clearPreview)

function close() {
    clearPreview()
    emit('update:modelValue', false)
}

function rowsOf(row: Row): number {
    return row.columns.find(c => c.Name === row.column)?.Rows ?? 0
}

const checkedRows = computed(() => rows.value.filter(r => r.checked))
const totalRows = computed(() => checkedRows.value.reduce((sum, r) => sum + rowsOf(r), 0))
const checkedTableCount = computed(() => checkedRows.value.reduce((sum, r) => sum + r.tables.length, 0))
const allChecked = computed(() => rows.value.length > 0 && checkedRows.value.length === rows.value.length)
const someChecked = computed(() => checkedRows.value.length > 0 && !allChecked.value)
const canStart = computed(() => !!preview.value && totalRows.value > 0 && !props.busy && !previewing.value)

function toggleAll(checked: boolean) {
    rows.value.forEach(r => { r.checked = checked })
}

function rowClass({ row }: { row: Row }) {
    return row.checked ? '' : 'is-unchecked'
}

function selectedMonth(): [number, number] {
    const [year, m] = month.value.split('-').map(Number)
    return [year, m]
}

async function runPreview() {
    clearPreview()
    const abort = new AbortController()
    previewAbort = abort
    previewing.value = true
    try {
        const [year, m] = selectedMonth()
        const data = await previewPurge(props.database, year, m, abort.signal)
        if (abort.signal.aborted) return
        preview.value = data
        rows.value = data.Tables.map(t => {
            const defaultRows = t.Columns.find(c => c.Name === t.DefaultColumn)?.Rows ?? 0
            return {
                name: t.Name,
                tables: t.Tables,
                isState: t.IsStateTable,
                totalRows: t.TotalRows,
                columns: t.Columns,
                column: t.DefaultColumn,
                // 狀態表與沒有資料要刪的預設不勾
                checked: !t.IsStateTable && defaultRows > 0,
                errors: t.Errors
            }
        }).sort((a, b) => rowsOf(b) - rowsOf(a) || a.name.localeCompare(b.name))
    } catch (err) {
        if (!abort.signal.aborted) errorText.value = `統計失敗：${errorMessage(err)}`
    } finally {
        if (previewAbort === abort) {
            previewAbort = null
            previewing.value = false
        }
    }
}

async function start() {
    if (!canStart.value || confirmText.value !== props.database) return
    starting.value = true
    try {
        const [year, m] = selectedMonth()
        const job = await startPurge({
            Database: props.database,
            Year: year,
            Month: m,
            Tables: checkedRows.value.map(r => ({ Table: r.name, Column: r.column })),
            ExpectedRows: totalRows.value
        })
        emit('started', job)
        close()
    } catch (err) {
        ElMessage.error(errorMessage(err))
    } finally {
        starting.value = false
    }
}

function formatTime(ts: string): string {
    return dayjs(ts).format('YYYY-MM-DD HH:mm')
}
</script>

<style scoped>
.purge {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.intro {
    margin: 0;
}

.month-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.month-picker {
    width: 150px;
}

.cutoff,
.muted,
.hint {
    font-size: 12px;
    color: var(--text-muted);
}

.summary b,
.danger {
    color: var(--el-color-danger);
}

.name-cell {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.name-cell .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.error {
    font-size: 12px;
    color: var(--el-color-danger);
}

.notes {
    margin: 0;
    padding-left: 18px;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.7;
}

.footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
}

.confirm-input {
    width: 260px;
}

/* 沒勾選的資料表淡化，一眼看出會刪哪些 */
:deep(.el-table__row.is-unchecked td.el-table__cell .cell) {
    opacity: 0.55;
}
</style>
