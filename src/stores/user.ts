import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import { userApi, USER_ROLE, type LoginResult } from '../api/user'
import { readSession, writeSession } from '@/composables/useSessionState'
import { AUTH_SESSION_KEY, setUnauthorizedHandler } from '../utils/http'

// 登入資訊存在 sessionStorage：頁面每 10 分鐘自動重新整理後仍維持登入，關掉分頁就登出
interface AuthSession {
    token: string
    account: string
    role: number
    roleName: string
}

const isAuthSession = (value: unknown): value is AuthSession => {
    const v = value as AuthSession
    return !!v && typeof v === 'object' && typeof v.token === 'string' && v.token !== ''
        && typeof v.account === 'string' && typeof v.role === 'number'
}

/** 系統管理者畫面閒置超過此時間自動登出 */
export const ADMIN_IDLE_LOGOUT_MS = 10 * 60 * 1000
// 最後操作時間也存在 sessionStorage，自動重新整理不會把閒置時間歸零
const LAST_ACTIVITY_KEY = 'auth-last-activity'

export const userStore = defineStore('user', {
    state: () => {
        const session = readSession<AuthSession>(AUTH_SESSION_KEY, isAuthSession)
        return {
            token: session?.token ?? '',
            account: session?.account ?? '',
            role: session?.role ?? null as number | null,
            roleName: session?.roleName ?? '',
        }
    },
    getters: {
        isLogin: (state) => state.token !== '',
        isAdmin: (state) => state.token !== '' && state.role === USER_ROLE.Admin,
    },
    actions: {
        async login(account: string, password: string) {
            const result = await userApi.login(account, password)
            this.setSession(result)
            markActivity(true)
            return result
        },
        /** 快速登入 gpm（畫面右上方時間點兩下）；原本登入其他帳號時，舊 token 一併作廢 */
        async quickLogin() {
            const oldToken = this.token
            const result = await userApi.quickLogin()
            this.setSession(result)
            markActivity(true)
            if (oldToken && oldToken !== result.Token) userApi.logout(oldToken).catch(() => { /* 到期也會失效 */ })
            return result
        },
        setSession(result: LoginResult) {
            this.token = result.Token
            this.account = result.Account
            this.role = result.Role
            this.roleName = result.RoleName
            writeSession(AUTH_SESSION_KEY, { token: this.token, account: this.account, role: this.role, roleName: this.roleName })
        },
        clearSession() {
            this.token = ''
            this.account = ''
            this.role = null
            this.roleName = ''
            writeSession(AUTH_SESSION_KEY, null)
        },
        /** 登出：先清本機（畫面立即隱藏系統管理者功能），再通知後端作廢 token */
        logout() {
            const token = this.token
            this.clearSession()
            if (token) userApi.logout(token).catch(() => { /* 後端連不上時 token 也會到期失效 */ })
        },
        /** 頁面載入時確認 token 仍有效（失效由 http 的 401 處理清掉） */
        async verify() {
            if (!this.token) return
            try {
                await userApi.me()
            } catch {
                // 401 已由 http 攔截處理；網路錯誤時維持登入狀態
            }
        },
    }
})

// 系統管理者 API 回 401（後端重新啟動、token 到期）：清掉登入狀態並提示
setUnauthorizedHandler(() => {
    const user = userStore()
    if (!user.isLogin) return
    user.clearSession()
    ElMessage.warning('登入已失效，請重新登入')
})

let lastActivityWrite = 0
/** 記錄最後操作時間（滑鼠移動很頻繁，最多每 5 秒寫一次） */
function markActivity(force = false) {
    const now = Date.now()
    if (!force && now - lastActivityWrite < 5000) return
    lastActivityWrite = now
    writeSession(LAST_ACTIVITY_KEY, now)
}

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

/**
 * 系統管理者畫面閒置超過 10 分鐘自動登出。回傳停止監看的函式。
 * 頁面載入時立即檢查一次：閒置期間剛好遇到自動重新整理，也會照樣登出
 */
export function startAdminIdleLogout(): () => void {
    const user = userStore()
    const onActivity = () => { if (user.isAdmin) markActivity() }
    const check = () => {
        if (!user.isAdmin) return
        const last = readSession<number>(LAST_ACTIVITY_KEY, v => typeof v === 'number')
        if (last == null) {
            markActivity(true)
            return
        }
        if (Date.now() - last >= ADMIN_IDLE_LOGOUT_MS) {
            user.logout()
            ElMessage.warning({ message: '畫面閒置超過 10 分鐘，已自動登出系統管理者', duration: 8000 })
        }
    }

    ACTIVITY_EVENTS.forEach(name => window.addEventListener(name, onActivity, { passive: true, capture: true }))
    check()
    const timer = window.setInterval(check, 15 * 1000)
    return () => {
        window.clearInterval(timer)
        ACTIVITY_EVENTS.forEach(name => window.removeEventListener(name, onActivity, { capture: true }))
    }
}
