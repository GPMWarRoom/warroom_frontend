<template>
    <el-card class="panel" shadow="never">
        <template #header>
            <div class="card-header">
                <div class="title">
                    <span>地圖規劃</span>
                    <span class="sub" v-if="tagStats">{{ tagStats }}</span>
                </div>
                <div class="toolbar">
                    <span class="label">Tag ID 區間</span>
                    <el-select v-model="selectedRange" class="range-select" placeholder="選擇區間"
                        :disabled="!rangeOptions.length">
                        <el-option v-for="range in rangeOptions" :key="range.start" :label="range.label"
                            :value="range.start" :disabled="range.free === 0" />
                    </el-select>
                    <span class="label">可用 Tag ID</span>
                    <el-select v-model="selectedTag" class="tag-select" filterable clearable
                        placeholder="選擇可用的 Tag ID" :disabled="!freeTagsInRange.length"
                        no-match-text="此區間沒有這個可用編號">
                        <el-option v-for="tag in freeTagsInRange" :key="tag" :label="String(tag)" :value="tag" />
                    </el-select>
                </div>
            </div>
        </template>

        <div class="map-wrap">
            <AGVCMapBase v-if="mapModel" :key="loadedSchema" :mapId="`planning-map-${loadedSchema}`"
                :mapModel="mapModel" showMode="planning" />
            <div v-else class="map-empty" v-loading="loading">{{ emptyText }}</div>
        </div>
    </el-card>
</template>
<script setup lang="ts">
import { ref, computed, watch, markRaw } from 'vue'
import AGVCMapBase from '../AGVC/maps/AGVCMapBase.vue'
import { getMap } from '@/api/map'

const props = defineProps<{
    schema: string
    /** 頁籤顯示中才載入地圖 */
    active: boolean
}>()

const TAG_RANGE_SIZE = 100

const mapModel = ref<any>(null)
const loadedSchema = ref('')
const loading = ref(false)
const loadFailed = ref(false)
let loadSeq = 0

async function loadMap(schema: string) {
    const seq = ++loadSeq
    loadedSchema.value = schema
    mapModel.value = null
    loadFailed.value = false
    if (!schema) return
    loading.value = true
    try {
        const data = await getMap(schema)
        if (seq !== loadSeq) return
        // 後端可能回 { Map: {...} }，也可能直接回含 Points 的地圖本體
        const mapData = data?.Points ? data : data?.Map
        if (mapData?.Points) {
            // 只畫圖資：不帶 AGV 與任務站點
            mapModel.value = markRaw({ Map: mapData })
        } else {
            loadFailed.value = true
        }
    } catch (e) {
        if (seq !== loadSeq) return
        console.error('地圖規劃：取得地圖失敗', e)
        loadFailed.value = true
    } finally {
        if (seq === loadSeq) loading.value = false
    }
}

// 頁籤顯示中、且場域與已載入的不同（或上次沒取到）時才載入
watch(
    () => [props.schema, props.active] as const,
    ([schema, active]) => {
        if (active && (schema !== loadedSchema.value || loadFailed.value)) loadMap(schema)
    },
    { immediate: true }
)

const emptyText = computed(() => {
    if (!props.schema) return '請先選擇場域'
    if (loading.value) return '載入地圖中...'
    return loadFailed.value ? '此場域無地圖資料' : ''
})

/** 地圖上已使用的 Tag ID（大於 0） */
const usedTags = computed(() => {
    const used = new Set<number>()
    const points = mapModel.value?.Map?.Points || {}
    Object.values(points).forEach((point: any) => {
        const tag = Number(point?.TagNumber ?? point?.tagNumber)
        if (Number.isInteger(tag) && tag > 0) used.add(tag)
    })
    return used
})

const maxUsedTag = computed(() => {
    let max = 0
    usedTags.value.forEach(tag => { if (tag > max) max = tag })
    return max
})

/** 挑選範圍上限：最大編號進位到整百（例如編號到 229 就看 1~300）；範圍內都用完時再往後加一個區間 */
const tagLimit = computed(() => {
    let limit = Math.max(TAG_RANGE_SIZE, Math.ceil(maxUsedTag.value / TAG_RANGE_SIZE) * TAG_RANGE_SIZE)
    const usedWithin = (n: number) => Array.from(usedTags.value).filter(tag => tag <= n).length
    while (usedWithin(limit) >= limit) limit += TAG_RANGE_SIZE
    return limit
})

const freeCount = (start: number, end: number) => {
    let count = 0
    for (let tag = start; tag <= end; tag++) if (!usedTags.value.has(tag)) count++
    return count
}

const rangeOptions = computed(() => {
    if (!mapModel.value) return []
    const options: { start: number; end: number; free: number; label: string }[] = []
    for (let start = 1; start <= tagLimit.value; start += TAG_RANGE_SIZE) {
        const end = start + TAG_RANGE_SIZE - 1
        const free = freeCount(start, end)
        options.push({ start, end, free, label: `${start}~${end}（可用 ${free} 個）` })
    }
    return options
})

const selectedRange = ref<number | null>(null)
const selectedTag = ref<number | null>(null)

// 換場域或地圖時：選第一個還有可用編號的區間
watch(rangeOptions, options => {
    const current = options.find(range => range.start === selectedRange.value)
    if (!current || current.free === 0) {
        selectedRange.value = options.find(range => range.free > 0)?.start ?? null
    }
}, { immediate: true })

const freeTagsInRange = computed(() => {
    const range = rangeOptions.value.find(r => r.start === selectedRange.value)
    if (!range) return []
    const tags: number[] = []
    for (let tag = range.start; tag <= range.end; tag++) if (!usedTags.value.has(tag)) tags.push(tag)
    return tags
})

// 選到的編號不在目前區間（換區間、換場域）就清掉
watch(freeTagsInRange, tags => {
    if (selectedTag.value != null && !tags.includes(selectedTag.value)) selectedTag.value = null
})

const tagStats = computed(() => {
    if (!mapModel.value) return ''
    const free = freeCount(1, tagLimit.value)
    return `已使用 ${usedTags.value.size} 個 Tag，最大編號 ${maxUsedTag.value} · 1~${tagLimit.value} 尚有 ${free} 個可用`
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
    padding: 0;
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

.toolbar .label {
    font-size: 13px;
    opacity: 0.8;
}

.range-select {
    width: 220px;
}

.tag-select {
    width: 170px;
}

.map-wrap {
    flex: 1;
    min-height: 0;
    position: relative;
}

.map-wrap :deep(.map-container) {
    min-height: 0;
    height: 100%;
}

.map-empty {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    opacity: 0.7;
}
</style>
