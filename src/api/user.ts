// api/user.ts：系統帳號（後端 public."Userinfo"）登入、登出與目前登入資訊

import { get, post } from '../utils/http';

/** 權限種類：0=一般使用者、1=系統管理者 */
export const USER_ROLE = {
    User: 0,
    Admin: 1
} as const

export interface LoginResult {
    Token: string
    Account: string
    Role: number
    RoleName: string
}

/** 快速登入（畫面右上方時間點兩下）登入的帳號 */
export const QUICK_LOGIN_ACCOUNT = 'gpm'

export const userApi = {
    login: (account: string, password: string) =>
        post('/api/User/Login', { Account: account, Password: password }) as unknown as Promise<LoginResult>,

    /** 快速登入 gpm：不需密碼（後端 appsettings.json 的 QuickLogin:Enabled 可關閉） */
    quickLogin: () => post('/api/User/QuickLogin') as unknown as Promise<LoginResult>,

    /** 確認 token 是否仍有效（後端重新啟動後 token 會失效） */
    me: () => get('/api/User/Me') as unknown as Promise<LoginResult>,

    /** 登出時本機登入資訊已清掉，token 直接帶在這次請求上 */
    logout: (token: string): Promise<unknown> =>
        post('/api/User/Logout', null, { headers: { Authorization: `Bearer ${token}` } })
}
