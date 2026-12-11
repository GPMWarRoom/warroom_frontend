import { onMounted, onUnmounted } from 'vue'
import { realTimeStore } from '@/stores/realTime'
import { useSignalR } from '@/composables/useSignalR'

/**
 * 確保有場域清單（realTime store 的 agvcList）：直接開啟這一頁、還沒進過場域資訊時向後端要一次。
 * 場域資訊頁已取得清單就直接共用；重複向後端要會讓場域資訊重新初始化。
 */
export function useChannelList() {
    const realTimeData = realTimeStore()
    const { on, off, connection, isConnected } = useSignalR()

    function handleReceiveChannels(schemas: any) {
        if (!schemas || schemas.length === 0) return
        realTimeData.setAgvcList(schemas)
    }

    onMounted(async () => {
        if (realTimeData.agvcList.length) return
        on('ReceiveChannels', handleReceiveChannels)
        try {
            if (isConnected.value) {
                await connection.value?.invoke('GetChannels')
            }
        } catch (err) {
            console.error('❌ 取得場域清單失敗：', err)
        }
    })

    onUnmounted(() => {
        off('ReceiveChannels', handleReceiveChannels)
    })
}
