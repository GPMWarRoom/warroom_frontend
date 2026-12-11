<template>
    <content-container>
        <div class="troubleshoot-page">
            <PageTabBar v-model="activeTab" :tabs="TABS" />
            <div class="troubleshoot-content">
                <!-- 只有系統管理者看得到（選單隱藏、路由擋下）；登出時直接卸載 -->
                <template v-if="user.isAdmin">
                    <Troubleshoot v-show="activeTab === 'track'" :active="pageActive && activeTab === 'track'" />
                </template>
            </div>
        </div>
    </content-container>
</template>
<script setup lang="ts">
import { ref, onActivated, onDeactivated } from 'vue'
import { Location } from '@element-plus/icons-vue'
import ContentContainer from '../components/ContentContainer.vue'
import PageTabBar from '../components/common/PageTabBar.vue'
import Troubleshoot from '../components/Troubleshoot/index.vue'
import { userStore } from '../stores/user'
import { useChannelList } from '@/composables/useChannelList'
import { useSessionRef, isOneOf } from '@/composables/useSessionState'

const user = userStore()

const TABS = [
    { name: 'track', label: '車況軌跡查詢', icon: Location },
] as const
// 自動重新整理後回到原本的頁籤
const activeTab = useSessionRef<string>('troubleshoot-tab', 'track', isOneOf(TABS.map(t => t.name)))

// 直接開這一頁時也要有場域清單
useChannelList()

// 頁面被 keep-alive 快取：離開這一頁時通知各頁籤（停止播放等），回來再繼續
const pageActive = ref(true)
onActivated(() => { pageActive.value = true })
onDeactivated(() => { pageActive.value = false })
</script>
<style scoped>
/* 版面比照管理與設定：上方頁籤，下方內容填滿剩餘空間 */
.troubleshoot-page {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: 2px solid transparent;
    border-radius: 12px;
    padding: 4px;
}

.troubleshoot-content {
    flex: 1;
    min-height: 0;
    margin-top: 6px;
    padding: 0 10px;
}
</style>
