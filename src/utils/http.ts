import axios from 'axios';
import type { AxiosInstance, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { ref } from 'vue'
import { readSession } from '@/composables/useSessionState'

/** 登入資訊在 sessionStorage 的 key（stores/user.ts 寫入） */
export const AUTH_SESSION_KEY = 'auth'

// 系統管理者 API 回 401 時的處理（由 stores/user.ts 註冊；這裡不直接 import store，避免循環相依）
let unauthorizedHandler: (() => void) | null = null
export function setUnauthorizedHandler(handler: () => void) {
    unauthorizedHandler = handler
}

const config = ref<{ API_URL?: string }>({})

// 載入設定檔的函式
async function loadConfig() {
  if (config.value.API_URL) return config.value
  try {
    const res = await fetch('/config.json')
    config.value = await res.json()
    return config.value
  } catch (err) {
    console.error('無法載入 config.json', err)
    return { API_URL: '/api' } // 備用方案
  }
}

// 基礎響應類型
interface BaseResponse<T = any> {
    code: number;
    data: T;
    message: string;
}

// 創建 axios 實例
const http: AxiosInstance = axios.create({
    timeout: 15000,
    headers: {
        'Content-Type': 'application/json',
    },
});

// 請求攔截器
http.interceptors.request.use(
    async (config: InternalAxiosRequestConfig) => {
        // 確保 config.json 已載入
        const cfg = await loadConfig();
        
        // 動態設定本次請求的 baseURL
        if (cfg.API_URL) {
            config.baseURL = cfg.API_URL;
        }

        // 已登入時帶上 token（請求自己帶 Authorization 時不覆蓋，例如登出）
        const token = readSession<{ token?: string }>(AUTH_SESSION_KEY)?.token;
        if (token && config.headers && !config.headers.Authorization) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// 響應攔截器
http.interceptors.response.use(
    (response) => {
        return response;
    },
    (error) => {
        // 統一錯誤處理
        if (error.response) {
            switch (error.response.status) {
                case 401:
                    // 帶著 token 卻被拒絕：登入已失效（登入、登出本身的 401 不算）
                    if (error.config?.headers?.Authorization && !/\/User\/(Login|QuickLogin|Logout)$/i.test(error.config.url || '')) {
                        unauthorizedHandler?.();
                    }
                    break;
                case 403:
                    // 處理禁止訪問
                    break;
                case 404:
                    // 處理未找到
                    break;
                default:
                    // 處理其他錯誤
                    break;
            }
        }
        return Promise.reject(error);
    }
);

// 封裝 GET 請求
export function get<T = any>(
    url: string,
    params?: any,
    config?: AxiosRequestConfig
): Promise<BaseResponse<T>> {
    return http.get(url, { params, ...config }).then(response => response.data);
}

// 封裝 POST 請求
export function post<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
): Promise<BaseResponse<T>> {
    return http.post(url, data, config).then(response => response.data);
}

// 封裝 PUT 請求
export function put<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
): Promise<BaseResponse<T>> {
    return http.put(url, data, config).then(response => response.data);
}

// 封裝 DELETE 請求
export function del<T = any>(
    url: string,
    config?: AxiosRequestConfig
): Promise<BaseResponse<T>> {
    return http.delete(url, config).then(response => response.data);
}

/** 組出完整的 API 網址，給瀏覽器直接開啟的連結用（例如下載檔案）；一般請求用上面的 get / post 即可 */
export async function apiUrl(path: string): Promise<string> {
    const cfg = await loadConfig();
    return (cfg.API_URL || '') + path;
}

/** 後端錯誤回 { message } 時顯示該訊息；其他情況顯示 axios 的訊息 */
export function errorMessage(err: any): string {
    const data = err?.response?.data
    if (data && typeof data === 'object' && typeof data.message === 'string') return data.message
    if (err?.code === 'ECONNABORTED') return '等候後端回應逾時'
    if (err?.response?.status) return `後端回應 HTTP ${err.response.status}`
    return err?.message || '未知錯誤'
}

// 導出實例
export default http;