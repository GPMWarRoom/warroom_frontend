<template>
    <content-container>
        <div class="h-100">
            <PageTabBar v-model="activeTab" :tabs="visibleTabs" />
            <div class="settings-content">
                <!-- 用 v-show：LOG 撈取可能還在等 API 回應，切換頁籤時不能卸載 -->
                <LogDownloadPanel v-show="activeTab === 'log'" v-model:schema="logField" />
                <!-- 資料庫管理、場域規劃、更新與還原、電腦資源統計只有系統管理者看得到；登出時直接卸載 -->
                <template v-if="user.isAdmin">
                    <DatabaseManager v-show="activeTab === 'database'" :active="pageActive && activeTab === 'database'" />
                    <FieldPlanning v-show="activeTab === 'planning'" :active="pageActive && activeTab === 'planning'" />
                    <SystemUpdate v-show="activeTab === 'update'" :active="pageActive && activeTab === 'update'" />
                    <PcResource v-show="activeTab === 'pcResource'" :active="pageActive && activeTab === 'pcResource'" />
                </template>
            </div>
        </div>
    </content-container>
</template>
<script setup lang="ts">
import { ref, computed, onMounted, onActivated, onDeactivated, watch } from 'vue'
import { Download, Coin, Compass, Upload, Monitor } from '@element-plus/icons-vue'
import { ElNotification } from 'element-plus'
import ContentContainer from '../components/ContentContainer.vue'
import PageTabBar from '../components/common/PageTabBar.vue'
import LogDownloadPanel from '../components/AGVC/LogDownload/index.vue'
import DatabaseManager from '../components/DatabaseManager/index.vue'
import FieldPlanning from '../components/FieldPlanning/index.vue'
import SystemUpdate from '../components/SystemUpdate/index.vue'
import PcResource from '../components/PcResource/index.vue'
import { realTimeStore } from '../stores/realTime'
import { userStore } from '../stores/user'
import { useChannelList } from '@/composables/useChannelList'
import { useSessionRef, isOneOf, readSession, writeSession } from '@/composables/useSessionState'

// 「更新與還原」完成後程式重新啟動、頁面重新整理（登入已失效），在這裡顯示結果
const updateResult = readSession<{ ok: boolean; mode: string; target: string; message: string }>(
    'update-result', v => !!v && typeof v === 'object')
if (updateResult) {
    writeSession('update-result', null)
    const what = updateResult.mode === 'restore' ? `還原為 ${updateResult.target}` : `以 ${updateResult.target} 更新`
    onMounted(() => ElNotification({
        title: `${what}：${updateResult.ok ? '完成' : '失敗'}`,
        message: `${updateResult.message}${updateResult.ok ? '。登入已失效，請重新登入' : ''}`,
        type: updateResult.ok ? 'success' : 'error',
        duration: 0,
        offset: 64     // 放在上方列下面，不要蓋住右上角的時間與「登入」
    }))
}

const realTimeData = realTimeStore()
const user = userStore()

const TABS = [
    { name: 'log', label: 'LOG撈取', icon: Download, adminOnly: false },
    { name: 'database', label: '資料庫管理', icon: Coin, adminOnly: true },
    { name: 'planning', label: '場域規劃', icon: Compass, adminOnly: true },
    { name: 'update', label: '更新與還原', icon: Upload, adminOnly: true },
    { name: 'pcResource', label: '電腦資源統計', icon: Monitor, adminOnly: true },
] as const
// 自動重新整理後回到原本的頁籤
const activeTab = useSessionRef<string>('settings-tab', 'log', isOneOf(TABS.map(t => t.name)))

// 系統管理者限定的頁籤：未登入系統管理者時隱藏；登出（含閒置自動登出）時停在這些頁籤就回到 LOG 撈取
const visibleTabs = computed(() => TABS.filter(tab => !tab.adminOnly || user.isAdmin))
// 更新／還原後自動重新整理：登入已失效，重新登入後回到「更新與還原」看結果與 LOG
let returnToUpdate = !!updateResult
watch(visibleTabs, tabs => {
    if (returnToUpdate && tabs.some(tab => tab.name === 'update')) {
        returnToUpdate = false
        activeTab.value = 'update'
    } else if (!tabs.some(tab => tab.name === activeTab.value)) activeTab.value = 'log'
}, { immediate: true })

// 頁面被 keep-alive 快取：離開再回來時資料庫管理要重新向後端取一次
const pageActive = ref(true)
onActivated(() => { pageActive.value = true })
onDeactivated(() => { pageActive.value = false })

// LOG 撈取的場域與場域資訊分開：預設帶入場域資訊目前的場域，之後各自切換互不影響
const logField = useSessionRef<string>('log-field', realTimeData.selectedAgvc, v => typeof v === 'string' && v !== '')

/** 選到的場域不在清單內時，改用場域資訊的場域，再不行就用清單第一個 */
function ensureFieldInList() {
    const list = realTimeData.agvcList
    if (!list.length || list.some(item => item.value === logField.value)) return
    logField.value = list.some(item => item.value === realTimeData.selectedAgvc)
        ? realTimeData.selectedAgvc
        : list[0].value
}

watch(() => realTimeData.agvcList, ensureFieldInList, { immediate: true })

// 場域資訊頁已取得場域清單就直接共用，沒有才向後端要
useChannelList()
</script>
<style scoped>
/* 版面比照場域資訊：上方頁籤，下方內容填滿剩餘空間 */
.h-100 {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: 2px solid transparent;
    border-radius: 12px;
    padding: 4px;
}

.settings-content {
    flex: 1;
    min-height: 0;
    margin-top: 6px;
    padding: 0 10px;
}
</style>
