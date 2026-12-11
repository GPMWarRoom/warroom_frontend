<template>
    <el-card class="my-2 task-card">
        <template #header>
            <div class="d-flex justify-content-between align-items-center">
                <span>任務列表</span>
                <div class="d-flex align-items-center header-actions">
                <el-button-group>
                    <el-button
                        :type="currentTab === 'current' ? 'primary' : 'info'"
                        size="small"
                        @click="currentTab = 'current'"
                    >當前任務</el-button>
                    <el-button
                        :type="currentTab === 'completed' ? 'primary' : 'info'"
                        size="small"
                        @click="currentTab = 'completed'"
                    >歷史記錄</el-button>
                    <el-button
                        :type="currentTab === 'query' ? 'primary' : 'info'"
                        size="small"
                        @click="currentTab = 'query'"
                    >查詢/匯出</el-button>
                </el-button-group>
                <el-tooltip content="放大檢視" placement="top">
                    <el-icon class="expand-icon" @click="isExpanded = true"><FullScreen /></el-icon>
                </el-tooltip>
                </div>
            </div>
        </template>

        <div class="content-body">
            <div v-if="currentTab === 'query'" class="query-section">
                <div class="query-bar">
                    <div class="query-item">
                        <span class="label">時間範圍:</span>
                        <el-date-picker
                            v-model="queryParams.dateRange"
                            type="datetimerange"
                            range-separator="-"
                            start-placeholder="開始"
                            end-placeholder="結束"
                            format="YYYY-MM-DD HH:mm:ss"
                            value-format="YYYY-MM-DD HH:mm:ss"
                            size="small"
                            style="width: 340px"
                        />
                    </div>
                    <div class="divider"></div>
                    <el-button 
                        @click="showFilterDialog = true" 
                        size="small"
                        icon="Filter"
                        :class="{ 'filter-active': isFiltered }"
                    >
                        其他條件
                    </el-button>
                    <div class="divider"></div>
                    <div class="action-group">
                        <el-button @click="searchFirstPage" icon="Search" size="small">查詢</el-button>
                        <el-button @click="handleExport" icon="Download" size="small">匯出</el-button>
                    </div>
                </div>
            </div>
            <div v-else-if="currentTab === 'completed'" class="query-section">
                <div class="query-bar">
                    <span class="label">最近 24 小時</span>
                    <div class="divider"></div>
                    <el-button @click="showFilterDialog = true" size="small" icon="Filter" :class="{ 'filter-active': isFiltered }">篩選</el-button>
                </div>
            </div>

            <div class="table-container">
                <el-table :data="filteredTasks" stripe height="100%">
                    <el-table-column show-overflow-tooltip prop="DesignatedAGVName" label="AGV" width="auto" align="center"/>
                    <!-- 當前任務還沒結束，顯示接收時間與開始時間；查詢/匯出以接收時間篩選（與派車系統相同）；歷史記錄顯示開始與結束時間 -->
                    <el-table-column v-if="currentTab !== 'completed'" show-overflow-tooltip prop="RecieveTime" label="接收時間" :formatter="taskTimeColumnFormatter" width="auto" align="center" />
                    <el-table-column show-overflow-tooltip prop="StartTime" label="開始時間" :formatter="taskTimeColumnFormatter" width="auto" align="center" />
                    <el-table-column v-if="currentTab !== 'current'" show-overflow-tooltip prop="FinishTime" label="結束時間" :formatter="taskTimeColumnFormatter" width="auto" align="center" />
                    <el-table-column show-overflow-tooltip prop="TaskName" label="任務ID" width="120" align="center" />
                    <el-table-column show-overflow-tooltip prop="Action" label="類型" width="auto" align="center">
                        <template #default="{ row }">
                            {{ actionMap[row.Action] }}
                        </template>
                    </el-table-column>
                    <el-table-column show-overflow-tooltip prop="FromName" label="起點" width="auto" align="center" />
                    <el-table-column show-overflow-tooltip prop="ToName" label="終點" width="auto" align="center" />
                    <el-table-column show-overflow-tooltip prop="State" label="狀態" width="120" align="center">
                        <template #default="{ row }">
                            <el-tag :type="getTaskStatusType(row.State)" :class="{ 'task-stage-dropoff': runningStage(row) === 'dropoff' }">{{ taskStateLabel(row) }}</el-tag>
                        </template>
                    </el-table-column>
                </el-table>
            </div>

            <div v-if="currentTab !== 'current'" class="pagination-container">
                <el-pagination
                    v-model:current-page="activePage"
                    @current-change="queryActiveTab"
                    :page-size="pageSize"
                    :total="activeResult.total"
                    layout="slot, prev, pager, next"
                    background
                    size="small"
                >
                    <span class="el-pagination__total">
                        總筆數: {{ activeResult.total }}
                    </span>
                </el-pagination>
            </div>
            <div v-else class="pagination-placeholder"></div>
        </div>

        <el-dialog
            v-model="isExpanded"
            width="90%"
            top="5vh"
            append-to-body
            class="expand-view-dialog"
        >
            <template #header>
                <div class="d-flex justify-content-between align-items-center expand-dialog-header">
                    <span>任務列表</span>
                    <el-button-group>
                        <el-button :type="currentTab === 'current' ? 'primary' : 'info'" size="small" @click="currentTab = 'current'">當前任務</el-button>
                        <el-button :type="currentTab === 'completed' ? 'primary' : 'info'" size="small" @click="currentTab = 'completed'">歷史記錄</el-button>
                        <el-button :type="currentTab === 'query' ? 'primary' : 'info'" size="small" @click="currentTab = 'query'">查詢/匯出</el-button>
                    </el-button-group>
                </div>
            </template>
            <div class="expanded-panel">
                <div v-if="currentTab === 'query'" class="query-section">
                    <div class="query-bar">
                        <div class="query-item">
                            <span class="label">時間範圍:</span>
                            <el-date-picker
                                v-model="queryParams.dateRange"
                                type="datetimerange"
                                range-separator="-"
                                start-placeholder="開始"
                                end-placeholder="結束"
                                format="YYYY-MM-DD HH:mm:ss"
                                value-format="YYYY-MM-DD HH:mm:ss"
                                size="small"
                                style="width: 340px"
                            />
                        </div>
                        <div class="divider"></div>
                        <el-button @click="showFilterDialog = true" size="small" icon="Filter" :class="{ 'filter-active': isFiltered }">其他條件</el-button>
                        <div class="divider"></div>
                        <div class="action-group">
                            <el-button @click="searchFirstPage" icon="Search" size="small">查詢</el-button>
                            <el-button @click="handleExport" icon="Download" size="small">匯出</el-button>
                        </div>
                    </div>
                </div>
                <div v-else-if="currentTab === 'completed'" class="query-section">
                    <div class="query-bar">
                        <span class="label">最近 24 小時</span>
                        <div class="divider"></div>
                        <el-button @click="showFilterDialog = true" size="small" icon="Filter" :class="{ 'filter-active': isFiltered }">篩選</el-button>
                    </div>
                </div>
                <div class="table-container">
                    <el-table :data="filteredTasks" stripe height="100%">
                        <el-table-column show-overflow-tooltip prop="DesignatedAGVName" label="AGV" align="center"/>
                        <el-table-column v-if="currentTab !== 'completed'" show-overflow-tooltip prop="RecieveTime" label="接收時間" :formatter="taskTimeColumnFormatter" align="center" />
                        <el-table-column show-overflow-tooltip prop="StartTime" label="開始時間" :formatter="taskTimeColumnFormatter" align="center" />
                        <el-table-column v-if="currentTab !== 'current'" show-overflow-tooltip prop="FinishTime" label="結束時間" :formatter="taskTimeColumnFormatter" align="center" />
                        <el-table-column show-overflow-tooltip prop="TaskName" label="任務ID" min-width="140" align="center" />
                        <el-table-column show-overflow-tooltip prop="Action" label="類型" align="center">
                            <template #default="{ row }">{{ actionMap[row.Action] }}</template>
                        </el-table-column>
                        <el-table-column show-overflow-tooltip prop="FromName" label="起點" align="center" />
                        <el-table-column show-overflow-tooltip prop="ToName" label="終點" align="center" />
                        <el-table-column show-overflow-tooltip prop="State" label="狀態" width="120" align="center">
                            <template #default="{ row }">
                                <el-tag :type="getTaskStatusType(row.State)" :class="{ 'task-stage-dropoff': runningStage(row) === 'dropoff' }">{{ taskStateLabel(row) }}</el-tag>
                            </template>
                        </el-table-column>
                    </el-table>
                </div>
                <div v-if="currentTab !== 'current'" class="pagination-container">
                    <el-pagination
                        v-model:current-page="activePage"
                        @current-change="queryActiveTab"
                        :page-size="pageSize"
                        :total="activeResult.total"
                        layout="slot, prev, pager, next"
                        background
                        size="small"
                    >
                        <span class="el-pagination__total">總筆數: {{ activeResult.total }}</span>
                    </el-pagination>
                </div>
            </div>
        </el-dialog>

        <el-dialog v-model="showFilterDialog" title="進階查詢條件" width="350px" center append-to-body>
            <el-form :model="queryParams.tasks" label-width="80px">
                <el-form-item label="AGV 名稱">
                    <el-select v-model="queryParams.tasks.agvName" placeholder="請選擇" style="width: 100%" clearable>
                        <el-option label="全部" value="all" />
                        <el-option
                            v-for="agv in realTimeData.AGVC_RealTimeDashboard_EQStatus_AGV"
                            :key="agv.Name"
                            :label="agv.Name"
                            :value="agv.Name"
                        />
                    </el-select>
                </el-form-item>
                <el-form-item label="任務ID">
                    <el-input v-model="queryParams.tasks.taskName" placeholder="輸入任務ID" clearable @keyup.enter="searchFirstPage" />
                </el-form-item>
                <el-form-item label="類型">
                    <el-select v-model="queryParams.tasks.action" placeholder="請選擇" style="width: 100%" clearable>
                        <el-option label="全部" value="all" />
                        <el-option label="移動" :value="0" />
                        <el-option label="取貨" :value="1" />
                        <el-option label="放貨" :value="7" />
                        <el-option label="充電" :value="8" />
                        <el-option label="搬運" :value="9" />
                    </el-select>
                </el-form-item>
                <el-form-item label="狀態">
                    <el-select v-model="queryParams.tasks.state" placeholder="請選擇" style="width: 100%" clearable>
                        <el-option label="全部" value="all" />
                        <el-option v-for="(label, value) in stateMap" :key="value" :label="label" :value="Number(value)" />
                    </el-select>
                </el-form-item>
                <el-form-item label="起點">
                    <el-input v-model="queryParams.tasks.fromStation" placeholder="輸入起點tag" clearable />
                </el-form-item>
                <el-form-item label="終點">
                    <el-input v-model="queryParams.tasks.toStation" placeholder="輸入終點tag" clearable />
                </el-form-item>
                <el-form-item>
                    <div style="display: flex; gap: 10px; width: 100%;">
                        <el-button @click="resetFilters" style="flex: 1">重置</el-button>
                        <el-button type="primary" @click="applyFilters" style="flex: 2">套用過濾條件</el-button>
                    </div>
                </el-form-item>
            </el-form>
        </el-dialog>
    </el-card>
</template>

<script setup lang="ts">
import { computed, ref, reactive, watch } from 'vue'
import { useSessionRef, isOneOf } from '@/composables/useSessionState'
import { realTimeStore } from '@/stores/realTime'
import { taskTimeColumnFormatter, formatTaskTime, UNKNOWN_TIME_TEXT } from '@/utils/taskTime'
import dayjs from 'dayjs'
import { FullScreen } from '@element-plus/icons-vue'

const emit = defineEmits(['realtime-action'])
const realTimeData = realTimeStore()
const isExpanded = ref(false)
const currentTab = useSessionRef<'current' | 'completed' | 'query'>('monitor-task-tab', 'current', isOneOf(['current', 'completed', 'query']))
const currentPage = ref(1)
const pageSize = ref(20)

const isFiltered = computed(() => {
    const t = queryParams.tasks;
    // 檢查各個欄位是否不等於初始值
    return t.agvName !== 'all' || 
           t.taskName !== '' || 
           t.action !== 'all' || 
           t.state !== 'all' || 
           t.fromStation !== '' || 
           t.toStation !== '';
});

const resetFilters = () => {
    queryParams.tasks = {
        agvName: 'all',
        taskName: '',
        action: 'all',
        state: 'all',
        fromStation: '',
        toStation: ''
    };
    searchFirstPage(); // 重置後自動查一次
    showFilterDialog.value = false;
};

const TASK_STATE_PROCESSING = 1

const filteredTasks = computed(() => {
    switch (currentTab.value) {
        case 'current':
            // 執行中的任務置頂，其餘維持後端原本的順序（sort 為穩定排序）
            return (realTimeData.AGVC_RealTimeDashboard_Tasks || [])
                .filter(task => task.IsCompleted === 0)
                .sort((a, b) => Number(b.State === TASK_STATE_PROCESSING) - Number(a.State === TASK_STATE_PROCESSING));
        case 'completed':
            return realTimeData.AGVC_RealTimeDashboard_History_Tasks.data || [];
        case 'query':
            return realTimeData.AGVC_RealTimeDashboard_Query_Tasks.data || [];
        default:
            return [];
    }
});

const taskStatustypes: Record<number, 'success' | 'warning' | 'info' | 'primary' | 'danger'> = {
    1: 'primary',
    4: 'success',
    5: 'warning',
    6: 'danger'
}

const getTaskStatusType = (status: number): 'success' | 'warning' | 'info' | 'primary' | 'danger' => {
    return taskStatustypes[status] ?? 'info'
}

const actionMap: Record<number, string> = {
    0: '移動', 1: '取貨', 7: '放貨', 8: '充電', 9: '搬運', 
}

// 任務狀態（列表的狀態欄與查詢條件的下拉選單共用）
const stateMap: Record<number, string> = {
    1: '執行中', 4: '已完成', 5: '待執行', 6: '失敗', 7: '已取消',
}

// 執行中任務的階段：依有無取料時間（UnloadTime）區分「前往取貨」與「前往放貨」
// - 起點就是 AGV（放貨任務，或起點為車名）貨已在車上，直接是前往放貨（與 AGVS 的 IsFromAGV 判斷相同）
// - 搬運：還沒取料是前往取貨，已取料是前往放貨；取貨任務還沒取料是前往取貨
// - 不看放料時間（LoadTime）：已放貨但任務還沒結束（狀態仍為執行中）時，仍顯示前往放貨
// - 充電、移動等沒有取放貨的任務維持「執行中」
const ACTION_UNLOAD = 1
const ACTION_CARRY = 9
type RunningStage = 'pickup' | 'dropoff' | null
const isFromAgv = (task: any) =>
    String(task.From_Station ?? '').toUpperCase().includes('AGV') || [2, 7].includes(task.Action)
const hasPickedUp = (task: any) => formatTaskTime(task.UnloadTime) !== UNKNOWN_TIME_TEXT
const runningStage = (task: any): RunningStage => {
    if (task.State !== TASK_STATE_PROCESSING) return null
    if (isFromAgv(task)) return 'dropoff'
    if (task.Action === ACTION_CARRY) return hasPickedUp(task) ? 'dropoff' : 'pickup'
    if (task.Action === ACTION_UNLOAD && !hasPickedUp(task)) return 'pickup'
    return null
}
const RUNNING_STAGE_TEXT: Record<'pickup' | 'dropoff', string> = { pickup: '前往取貨', dropoff: '前往放貨' }
const taskStateLabel = (task: any) => {
    const stage = runningStage(task)
    return stage ? RUNNING_STAGE_TEXT[stage] : (stateMap[task.State] ?? String(task.State ?? ''))
}

const showFilterDialog = ref(false)

const queryParams = reactive({
    dateRange: [
        dayjs().subtract(7, 'day').startOf('day').format('YYYY-MM-DD HH:mm:ss'),
        dayjs().endOf('day').format('YYYY-MM-DD HH:mm:ss')
    ],
    tasks: {
        agvName: 'all',
        taskName: '',
        action: 'all',
        state: 'all',
        fromStation: '',
        toStation: ''
    }
})

const handleQuery = () => {
    emit('realtime-action', {
        type: 'query',
        target: 'tasks',
        dateRange: queryParams.dateRange,
        params: {
            ...queryParams.tasks,
            page: currentPage.value,
            pageSize: pageSize.value
        },
    })
}

const handleExport = () => {
    emit('realtime-action', {
        type: 'export',
        target: 'tasks',
        dateRange: queryParams.dateRange,
        params: queryParams.tasks,
    })
}

// 歷史記錄：最近 24 小時已結束（完成／失敗／取消）的任務，由後端分頁；篩選條件與查詢/匯出共用「其他條件」
const HISTORY_HOURS = 24
const historyPage = ref(1)

const fetchHistory = () => {
    emit('realtime-action', {
        type: 'query',
        target: 'tasks',
        scope: 'history',
        dateRange: [
            dayjs().subtract(HISTORY_HOURS, 'hour').format('YYYY-MM-DD HH:mm:ss'),
            dayjs().format('YYYY-MM-DD HH:mm:ss')
        ],
        params: {
            ...queryParams.tasks,
            completedOnly: true,
            page: historyPage.value,
            pageSize: pageSize.value
        },
    })
}

// 歷史記錄與查詢/匯出各有自己的頁碼與結果，分頁元件依目前分頁切換
const activeResult = computed(() => currentTab.value === 'completed'
    ? realTimeData.AGVC_RealTimeDashboard_History_Tasks
    : realTimeData.AGVC_RealTimeDashboard_Query_Tasks)
const activePage = computed({
    get: () => currentTab.value === 'completed' ? historyPage.value : currentPage.value,
    set: (page: number) => {
        if (currentTab.value === 'completed') historyPage.value = page
        else currentPage.value = page
    }
})
const queryActiveTab = () => {
    if (currentTab.value === 'completed') fetchHistory()
    else handleQuery()
}

// 按查詢或改了條件時從第一頁開始，避免停在新結果沒有的頁數
const searchFirstPage = () => {
    activePage.value = 1
    queryActiveTab()
}

const applyFilters = () => {
    showFilterDialog.value = false
    searchFirstPage();
}

// 切到歷史記錄時查詢；切換場域時回到第一頁重查；有任務結束（推播的已結束任務有變化）時更新目前這頁
watch(currentTab, (tab) => {
    if (tab === 'completed') fetchHistory()
}, { immediate: true })

watch(() => realTimeData.selectedAgvc, () => {
    realTimeData.AGVC_RealTimeDashboard_History_Tasks = { data: [], total: 0 }
    historyPage.value = 1
    if (currentTab.value === 'completed') fetchHistory()
})

const finishedTasksKey = computed(() => (realTimeData.AGVC_RealTimeDashboard_Tasks || [])
    .filter(task => task.IsCompleted === 1)
    .map(task => `${task.TaskName}:${task.State}`)
    .join('|'))
watch(finishedTasksKey, () => {
    if (currentTab.value === 'completed') fetchHistory()
})
</script>

<style scoped>
/* 1. 設定 Card 固定高度 */
.task-card {
    height: 350px; /* 您可以根據需要調整此像素值 */
    display: flex;
    flex-direction: column;
}

/* 2. 讓 Card Body 撐滿並內部使用 Flex */
:deep(.el-card__body) {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 0; /* 移除預設 padding 以便內部精確控制 */
    overflow: hidden;
}

.content-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

/* 3. 各區塊間距調整 */
.query-section {
    padding: 5px 5px;
    flex-shrink: 0; /* 防止被壓縮 */
}

.table-container {
    flex: 1; /* 自動填滿剩餘高度 */
    padding: 5 5px; /* 回補剛剛 card body 拿掉的 padding */
    overflow: hidden;
}

.pagination-container {
    padding: 5px 5px;
    flex-shrink: 0;
}

.pagination-placeholder {
    height: 15px; /* 當沒有分頁時佔用的小空間，確保表格不會貼死底部 */
}

.query-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: nowrap;
}

.query-item {
    display: flex;
    align-items: center;
    gap: 8px;
}

.label {
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
}

.divider {
    width: 1px;
    height: 20px;
    background-color: var(--border-color);
    margin: 0 4px;
}

.action-group {
    display: flex;
    gap: 8px;
    margin-left: 4px;
}

:deep(.el-range-editor.el-input__inner) {
    padding: 0 10px;
}

:deep(.el-pagination__total) {
    font-weight: 500;
    margin-right: 16px;
}

:deep(.el-pager li) {
    margin: 0 2px;
    border-radius: 4px;
}

.filter-active {
    background-color: color-mix(in srgb, var(--accent-color) 15%, transparent) !important;
    border-color: var(--accent-color) !important;
    color: var(--accent-color) !important;
    box-shadow: 0 0 8px color-mix(in srgb, var(--accent-color) 35%, transparent);
}

.filter-active:hover {
    background-color: color-mix(in srgb, var(--accent-color) 28%, transparent) !important;
    box-shadow: 0 0 10px color-mix(in srgb, var(--accent-color) 50%, transparent);
}

.header-actions {
    gap: 8px;
}

.expand-icon {
    cursor: pointer;
    font-size: 16px;
}

.expanded-panel {
    height: 80vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.expand-dialog-header {
    width: 100%;
    padding-right: 24px;
}
</style>

<style>
/* 前往放貨：與前往取貨（藍）、待執行（橘）、完成（綠）、失敗（紅）區分的紫色；黑暗主題用較亮的紫色
   （放在非 scoped 區塊，才能依 html.dark 切換；class 名稱只用在任務列表） */
.el-tag.task-stage-dropoff {
    --el-tag-bg-color: color-mix(in srgb, #8b5cf6 14%, transparent);
    --el-tag-border-color: color-mix(in srgb, #8b5cf6 45%, transparent);
    --el-tag-hover-color: color-mix(in srgb, #8b5cf6 24%, transparent);
    --el-tag-text-color: #6d28d9;
}

html.dark .el-tag.task-stage-dropoff {
    --el-tag-text-color: #b39dfc;
}
</style>
