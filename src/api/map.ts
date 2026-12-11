export const getMap = async (name: string) => {
    const schema = name.endsWith('.json') ? name.replace('.json', '') : name;

    // 改為呼叫 DataAskController 中定義的 API 路由
    return fetch(`/dashboardHub/api/AGVC/${encodeURIComponent(schema)}`)
        .then(res => {
            if (!res.ok) throw new Error('Map not found')
            return res.json()
        })
}

/**
 * 取得場域地圖：後端快取沒有時立刻向派車主機撈取（refresh＝true 時一律重新撈取）。
 * 失敗時丟出後端回的錯誤訊息
 */
export const fetchLayout = async (schema: string, refresh = false) => {
    const query = refresh ? 'refresh=true' : 'fetch=true'
    const res = await fetch(`/dashboardHub/api/AGVC/${encodeURIComponent(schema)}?${query}`)
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new Error(data?.message || `撈取地圖失敗（HTTP ${res.status}）`)
    return data
}
