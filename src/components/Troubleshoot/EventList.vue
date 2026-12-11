<template>
    <div class="event-list">
        <div class="event-filter">
            <el-select v-model="kinds" multiple collapse-tags collapse-tags-tooltip clearable placeholder="全部類型" size="small"
                class="kind-select">
                <el-option v-for="(label, kind) in EVENT_KIND_LABELS" :key="kind" :label="label" :value="kind" />
            </el-select>
            <el-input v-model="keyword" size="small" clearable placeholder="搜尋內容" class="keyword" />
            <el-checkbox v-model="warnOnly" size="small">只看警告／異常</el-checkbox>
            <el-checkbox v-model="follow" size="small">跟著播放</el-checkbox>
        </div>
        <div class="event-count">
            {{ filtered.length }} 筆<span v-if="inRange">（時間軸顯示範圍內）</span><span v-if="filtered.length > MAX_ROWS">（只列出前 {{ MAX_ROWS }} 筆，請縮小時間範圍或篩選）</span>
        </div>
        <div ref="listRef" class="event-rows">
            <div v-for="(ev, index) in shown" :key="index" class="event-row"
                :class="[`level-${ev.Level}`, { current: index === currentIndex }]" :data-index="index"
                @click="emit('seek', ev.T)">
                <span class="time">{{ formatClock(ev.T, true) }}</span>
                <span class="content">
                    <span class="kind">{{ EVENT_KIND_LABELS[ev.Kind] || ev.Kind }}</span>
                    <!-- 只有一台車時不重複顯示車號 -->
                    <span v-if="multiVehicle" class="vehicle" :style="{ color: vehicleColors[ev.vehicle] }">{{ ev.vehicle }}</span>
                    <span class="message">{{ ev.Message }}</span>
                </span>
            </div>
            <div v-if="!shown.length" class="empty">沒有符合的事件</div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import type { VehicleLogEventKind } from '@/api/troubleshoot'
import { EVENT_KIND_LABELS, formatClock, type TimelineEvent } from './trackUtils'
import { useSessionRef } from '@/composables/useSessionState'

const props = defineProps<{
    events: TimelineEvent[]
    cursor: number
    vehicleColors: Record<string, string>
    /** 變更時（重新查詢）清單捲回最上面 */
    resetKey: number
    /** 事件只列出時間軸顯示範圍內的 */
    inRange?: boolean
}>()

const emit = defineEmits<{ (e: 'seek', t: number): void }>()

const MAX_ROWS = 3000
const kinds = useSessionRef<VehicleLogEventKind[]>('troubleshoot-event-kinds', [], Array.isArray)
const warnOnly = useSessionRef('troubleshoot-warn-only', false, v => typeof v === 'boolean')
const follow = useSessionRef('troubleshoot-follow', true, v => typeof v === 'boolean')
const keyword = ref('')
const listRef = ref<HTMLDivElement>()

const filtered = computed(() => {
    const word = keyword.value.trim().toLowerCase()
    return props.events.filter(ev =>
        (!kinds.value.length || kinds.value.includes(ev.Kind))
        && (!warnOnly.value || ev.Level >= 1)
        && (!word || ev.Message.toLowerCase().includes(word) || ev.vehicle.toLowerCase().includes(word)))
})
const shown = computed(() => filtered.value.slice(0, MAX_ROWS))
const multiVehicle = computed(() => new Set(props.events.map(ev => ev.vehicle)).size > 1)

/** 播放時間之前最近的一筆事件 */
const currentIndex = computed(() => {
    const list = shown.value
    let lo = 0, hi = list.length - 1, found = -1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (list[mid].T <= props.cursor) { found = mid; lo = mid + 1 } else hi = mid - 1
    }
    return found
})

// 重新查詢後回到清單最上面
watch(() => props.resetKey, () => {
    if (listRef.value) listRef.value.scrollTop = 0
})

/** 捲到播放位置的那一筆 */
function scrollToCurrent() {
    const index = currentIndex.value
    if (!follow.value || index < 0) return
    nextTick(() => {
        const row = listRef.value?.querySelector<HTMLElement>(`[data-index="${index}"]`)
        row?.scrollIntoView({ block: 'nearest' })
    })
}

watch(currentIndex, scrollToCurrent)
// 時間軸縮放後清單內容換了，索引可能剛好沒變
watch(() => props.events, scrollToCurrent)
</script>
<style scoped>
.event-list {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    gap: 6px;
}

.event-filter {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
}

.kind-select {
    width: 170px;
}

.keyword {
    width: 140px;
}

.event-count {
    font-size: 12px;
    opacity: 0.7;
}

.event-rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    border: 1px solid var(--border-color);
    border-radius: 8px;
}

.event-row {
    display: grid;
    grid-template-columns: 84px 1fr;
    gap: 6px;
    align-items: baseline;
    padding: 4px 8px;
    font-size: 12px;
    line-height: 1.5;
    border-bottom: 1px solid var(--border-color);
    border-left: 3px solid transparent;
    cursor: pointer;
}

.event-row:hover {
    background: rgba(128, 128, 128, 0.12);
}

.event-row.current {
    background: rgba(64, 158, 255, 0.18);
}

.event-row.level-1 {
    border-left-color: #E6A23C;
}

.event-row.level-2 {
    border-left-color: #F56C6C;
}

.event-row.level-2 .message {
    color: #F56C6C;
}

.time {
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
}

.content {
    min-width: 0;
    word-break: break-word;
}

.vehicle {
    font-weight: 600;
    margin-right: 6px;
}

.kind {
    display: inline-block;
    margin-right: 6px;
    padding: 0 5px;
    font-size: 11px;
    line-height: 16px;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.18);
}

.empty {
    padding: 24px;
    text-align: center;
    opacity: 0.6;
    font-size: 13px;
}
</style>
