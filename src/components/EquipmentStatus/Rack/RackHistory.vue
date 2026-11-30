<template>
    <div class="rack-history">
        <div class="dashboard-grid">
            <!-- 左半部：Chart -->
            <div class="panel">
                <div class="card">
                    <h3 class="flex-header">
                        <span>Rack 水位變化</span>
                        <el-select v-model="selectedWip" size="small" style="width: 150px;">
                            <el-option v-for="wip in availableWips" :key="wip" :label="wip" :value="wip" />
                        </el-select>
                    </h3>
                    <div class="content chart-wrapper">
                        <!-- 可縮放時間軸；換 Rack 時重建圖表，縮放範圍回到全部 -->
                        <LineChart
                            v-if="chartData.length > 0"
                            :key="selectedWip"
                            zoomable
                            :datas="chartData"
                            :xAxisName="'時間'"
                            :yAxisName="'水位'"
                            class="w-100 h-100"
                        />
                        <el-empty v-else description="無水位資料" class="w-100 h-100" />
                    </div>
                </div>
            </div>
            
            <!-- 右半部：List -->
            <div class="panel">
                <div class="card">
                    <h3 class="flex-header">
                        <span>Rack水位紀錄列表</span>
                        <div class="header-actions">
                            <el-input
                                v-model="cstKeyword"
                                size="small"
                                placeholder="輸入貨物ID查詢"
                                :prefix-icon="Search"
                                clearable
                                style="width: 180px"
                            />
                            <el-button size="small" type="success" @click="exportFilteredCsv">按照篩選時間匯出CSV</el-button>
                        </div>
                    </h3>
                    <div class="content">
                        <div class="table-wrapper">
                            <el-table :data="paginatedData" height="100%" stripe style="width: 100%" :empty-text="cstKeyword ? '篩選時間內查無此貨物ID的紀錄' : '無資料'">
                                <el-table-column prop="wipName" label="Rack 名稱" />
                                <el-table-column prop="level" label="水位%" />
                                <el-table-column label="異動CSTID">
                                    <template #default="scope">
                                        <div v-for="(id, index) in String(scope.row.cstId).split(',')" :key="index">
                                            {{ id.trim() }}
                                        </div>
                                    </template>
                                </el-table-column>
                                <el-table-column prop="updateTime" label="更新時間" />
                            </el-table>
                        </div>
                        <div class="pagination-wrapper">
                            <el-pagination
                                v-model:current-page="currentPage"
                                :page-size="pageSize"
                                layout="total, prev, pager, next"
                                :total="total"
                                @current-change="handleCurrentChange"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import LineChart from '@/components/common/charts/LineChart.vue'
import { realTimeStore } from '@/stores/realTime'

const realTimeData = realTimeStore()

const allData = computed(() => {
    // 假設你的 store 有接收到 RackHistory 的陣列
    const rawHistory = realTimeData.RackHistory || [] 
    
    // 將後端的欄位對應到前端原有的格式
    return rawHistory.map((item: any) => ({
        wipName: item.RackName,
        level: item.Level,
        cstId: item.CSTID || '-',
        updateTime: dayjs(item.UpdateTime).format('YYYY-MM-DD HH:mm:ss'),
        timestamp: dayjs(item.UpdateTime).valueOf()
    })).sort((a, b) => b.timestamp - a.timestamp); // 最新在最上面
})

const availableWips = computed(() => {
    return Array.from(new Set(allData.value.map(item => item.wipName)))
})
const selectedWip = ref(availableWips.value[0] || '')

import { watch } from 'vue'
watch(availableWips, (newWips) => {
    // 當可選的 WIP 清單改變時，如果目前選中的 WIP 不在清單內，就自動選擇第一個
    if (!selectedWip.value || !newWips.includes(selectedWip.value)) {
        selectedWip.value = newWips[0] || ''
    }
})

// 時間過濾：按照主頁篩選的時間顯示資料
const timeFilteredData = computed(() => {
    if (realTimeData.DateRange && realTimeData.DateRange.length === 2) {
        const start = dayjs(realTimeData.DateRange[0]).valueOf()
        const end = dayjs(realTimeData.DateRange[1]).valueOf()
        return allData.value.filter(item => item.timestamp >= start && item.timestamp <= end)
    }
    return allData.value
})

// 1. 過濾出所選 WIP 的紀錄供圖表使用
const filteredData = computed(() => {
    if (!selectedWip.value) return []
    return timeFilteredData.value.filter(item => item.wipName === selectedWip.value)
})

// 依貨物ID查詢：在篩選時間內已載入的紀錄中，找異動CSTID含有輸入文字的筆數（不分大小寫，可只輸入部分ID）
const cstKeyword = ref('')
const listData = computed(() => {
    const keyword = cstKeyword.value.trim().toLowerCase()
    if (!keyword) return timeFilteredData.value
    return timeFilteredData.value.filter(item =>
        String(item.cstId).split(',').some(id => id.trim().toLowerCase().includes(keyword))
    )
})

// 2. 分頁邏輯
const currentPage = ref(1)
const pageSize = ref(15)
const total = computed(() => listData.value.length)

const paginatedData = computed(() => {
    const start = (currentPage.value - 1) * pageSize.value
    const end = start + pageSize.value
    return listData.value.slice(start, end)
})

// 換了查詢的貨物ID就回到第一頁
watch(cstKeyword, () => {
    currentPage.value = 1
})

const handleCurrentChange = (val: number) => {
    currentPage.value = val
}

// 3. Chart Data (依照時間升冪排列給圖表使用)
const chartData = computed(() => {
    if (filteredData.value.length === 0) return []
    
    // 圖表通常是左到右 (舊到新)，所以重新排序
    const sorted = [...filteredData.value].sort((a, b) => a.timestamp - b.timestamp)
    return [
        {
            name: 'WIP 水位%',
            xData: sorted.map(item => dayjs(item.timestamp).format('YYYY-MM-DD HH:mm')),
            yData: sorted.map(item => item.level)
        }
    ]
})

// CSV 匯出共用函數
const downloadCsv = (data: any[], filename: string) => {
    if (!data.length) {
        ElMessage.warning('無資料可匯出')
        return
    }
    const headers = ['WIP 名稱', '水位%', '異動CSTID', '更新時間']
    const csvRows = [
        headers.join(','),
        ...data.map(row => {
            const formattedCstId = `"${String(row.cstId).replace(/,/g, '\n')}"`
            return `${row.wipName},${row.level},${formattedCstId},${row.updateTime}`
        })
    ]
    const csvContent = "\uFEFF" + csvRows.join('\n') // 加入 BOM 讓 Excel 正常顯示中文
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
}

// 按照篩選時間匯出CSV (使用 AGVC.vue 的 DateRange)
const exportFilteredCsv = () => {
    if (realTimeData.DateRange && realTimeData.DateRange.length === 2) {
        const start = dayjs(realTimeData.DateRange[0]).valueOf()
        const end = dayjs(realTimeData.DateRange[1]).valueOf()
        const rangeData = allData.value.filter(item => item.timestamp >= start && item.timestamp <= end)
        const startDateStr = dayjs(start).format('YYYYMMDD')
        const endDateStr = dayjs(end).format('YYYYMMDD')
        downloadCsv(rangeData, `AllRack_Data_${startDateStr}_to_${endDateStr}.csv`)
    } else {
        ElMessage.warning('未設定有效的時間範圍')
    }
}
</script>

<style scoped lang="scss">
.rack-history {
    height: 100%;
    width: 100%;
    box-sizing: border-box;
    padding-top: 8px;
    overflow: hidden; /* 保證不超出黃框(父容器) */
}

.dashboard-grid {
    display: flex;
    width: 100%;
    height: 100%;
    gap: 8px; /* 左右卡片間距 */
}

.panel {
    flex: 1; /* 左右各佔 50% */
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.card {
    background: var(--card-bg);
    border: 1px solid var(--card-border-color);
    border-radius: var(--radius-card);
    box-shadow: var(--glass-shadow);
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden; // 防止內容超出圓角
    
    h3 {
        margin: 0;
        padding: 12px 16px;
        background: var(--surface-2);
        color: var(--text-color);
        font-size: 1.1rem;
        border-bottom: 1px solid var(--border-color);
        flex-shrink: 0; // 標題高度固定
    }

    .flex-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 8px 16px;
    }

    .header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .content {
        flex: 1;
        min-height: 0; // 關鍵：讓 flex 容器可以向內縮小，不被內容撐開
        display: flex;
        flex-direction: column;
    }

    .chart-wrapper {
        padding: 10px;
        position: relative;
        width: 100%;
        height: 100%;
        box-sizing: border-box;
    }
}

.table-wrapper {
    flex: 1;
    min-height: 0; /* 讓表格自己處理滾動，不會撐破父容器 */
    width: 100%;
}

.pagination-wrapper {
    padding: 8px;
    display: flex;
    justify-content: flex-end;
    flex-shrink: 0; /* 固定高度不被擠壓 */
}

.w-100 { width: 100%; }
.h-100 { height: 100%; }

// Table 樣式調整 (深色主題)
:deep(.el-table) {
    background-color: transparent !important;
    --el-table-border-color: var(--border-color);
    --el-table-header-bg-color: var(--table-header-bg);
    --el-table-header-text-color: var(--text-color);
    --el-table-tr-bg-color: var(--card-bg);
    --el-table-row-hover-bg-color: var(--table-hover-bg);
}
:deep(.el-table th.el-table__cell) {
    background-color: var(--surface-2) !important;
    border-bottom: 1px solid var(--border-color) !important;
}
:deep(.el-table tr) {
    background-color: var(--card-bg) !important;
}
:deep(.el-table--striped .el-table__body tr.el-table__row--striped td.el-table__cell) {
    background: var(--surface-2) !important;
}
:deep(.el-table td.el-table__cell) {
    border-bottom: 1px solid var(--border-color) !important;
    color: var(--text-color);
}

// Pagination 樣式調整
:deep(.el-pagination) {
    --el-pagination-bg-color: transparent;
    --el-pagination-text-color: var(--text-color);
    --el-pagination-button-disabled-bg-color: transparent;
    --el-pagination-hover-color: var(--accent-color);
}
:deep(.el-pagination .el-pager li) {
    background-color: transparent !important;
    color: var(--text-color);
}
:deep(.el-pagination .el-pager li.is-active) {
    color: var(--accent-color);
    font-weight: bold;
}
:deep(.el-pagination button) {
    background-color: transparent !important;
    color: var(--text-color);
}
:deep(.el-pagination__total) {
    color: var(--text-color);
}
</style>