<template>
    <div class="field-planning">
        <div class="planning-bar">
            <el-radio-group v-model="activeView">
                <el-radio-button value="map">地圖規劃</el-radio-button>
                <el-radio-button value="equipment">設備總表</el-radio-button>
                <el-radio-button value="hub">網路 Hub</el-radio-button>
            </el-radio-group>
            <div class="field-select">
                <span>場域</span>
                <el-select v-model="field" placeholder="選擇場域" filterable>
                    <el-option v-for="item in realTimeData.agvcList" :key="item.value" :label="item.name" :value="item.value" />
                </el-select>
            </div>
        </div>
        <MapPlanning v-show="activeView === 'map'" :schema="field" :active="active && activeView === 'map'" />
        <EquipmentTable v-show="activeView === 'equipment'" :schema="field" :schemaLabel="fieldLabel"
            :active="active && activeView === 'equipment'" />
        <HubPlanning v-show="activeView === 'hub'" :schema="field" :schemaLabel="fieldLabel"
            :active="active && activeView === 'hub'" />
    </div>
</template>
<script setup lang="ts">
import { computed, watch } from 'vue'
import MapPlanning from './MapPlanning.vue'
import EquipmentTable from './EquipmentTable.vue'
import HubPlanning from './HubPlanning.vue'
import { realTimeStore } from '@/stores/realTime'
import { useSessionRef, isOneOf } from '@/composables/useSessionState'

defineProps<{
    /** 「場域規劃」頁籤顯示中 */
    active: boolean
}>()

const realTimeData = realTimeStore()

const VIEWS = ['map', 'equipment', 'hub'] as const
const activeView = useSessionRef<string>('planning-view', 'map', isOneOf(VIEWS))

// 場域與場域資訊分開：預設帶入場域資訊目前的場域，之後各自切換互不影響
const field = useSessionRef<string>('planning-field', realTimeData.selectedAgvc, v => typeof v === 'string' && v !== '')

const fieldLabel = computed(() =>
    realTimeData.agvcList.find(item => item.value === field.value)?.name || field.value
)

/** 選到的場域不在清單內時，改用場域資訊的場域，再不行就用清單第一個 */
watch(() => realTimeData.agvcList, list => {
    if (!list.length || list.some(item => item.value === field.value)) return
    field.value = list.some(item => item.value === realTimeData.selectedAgvc)
        ? realTimeData.selectedAgvc
        : list[0].value
}, { immediate: true })
</script>
<style scoped>
.field-planning {
    height: 100%;
    width: 100%;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
}

.planning-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
}

.field-select {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
}

.field-select .el-select {
    width: 220px;
}
</style>
