<template>
    <div class="login-container">
        <div class="login-box">
            <h1>系統登入</h1>
            <form @submit.prevent="handleLogin">
                <div class="form-group">
                    <label for="account">帳號</label>
                    <input
                        id="account"
                        v-model="account"
                        type="text"
                        required
                        autocomplete="username"
                        placeholder="請輸入帳號">
                </div>
                <div class="form-group">
                    <label for="password">密碼</label>
                    <input
                        id="password"
                        v-model="password"
                        type="password"
                        required
                        autocomplete="current-password"
                        placeholder="請輸入密碼">
                </div>
                <div v-if="errorMessage" class="error-message">{{ errorMessage }}</div>
                <button type="submit" :disabled="isLoading"> {{ isLoading ? '登入中...' : '登入' }} </button>
                <a href="#" class="back-link" @click.prevent="goBack">返回</a>
            </form>
        </div>
    </div>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { userStore } from '../stores/user'
const route = useRoute()
const router = useRouter()
const user = userStore()
const account = ref('')
const password = ref('')
const isLoading = ref(false)
const errorMessage = ref('')

/** 回到進入登入頁前的頁面（只接受站內路徑） */
const redirectPath = () => {
    const redirect = route.query.redirect
    return typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('/login') ? redirect : '/'
}

const goBack = () => router.replace(redirectPath())

const handleLogin = async () => {
    try {
        errorMessage.value = ''
        isLoading.value = true
        const result = await user.login(account.value, password.value)
        password.value = ''
        ElMessage.success(`已登入：${result.Account}（${result.RoleName}）`)
        router.replace(redirectPath())
    } catch (error: any) {
        errorMessage.value = error?.response?.data?.message
            || (error?.response ? '登入失敗，請稍後再試' : '無法連線到伺服器')
    } finally {
        isLoading.value = false
    }
}
</script>
<style scoped>
.login-container {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    /* 背景沿用全域漸層 */
}

.login-box {
    background: var(--card-bg);
    /* 深色卡片背景 */
    padding: 2rem;
    border-radius: var(--radius-card);
    box-shadow: var(--glass-shadow);
    width: 100%;
    max-width: 400px;
    border: 1px solid var(--card-border-color);
    backdrop-filter: var(--glass-blur);
    /* 添加邊框 */
}

h1 {
    margin-bottom: 1.5rem;
    color: var(--text-color);
    /* 白色標題 */
    text-align: center;
}

.form-group {
    margin-bottom: 1.25rem;
}

label {
    display: block;
    margin-bottom: 0.5rem;
    color: var(--text-muted);
    /* 淺灰色標籤 */
    font-size: 0.9rem;
}

input {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--border-strong);
    /* 深色邊框 */
    border-radius: var(--radius-control);
    font-size: 1rem;
    background-color: var(--el-fill-color-blank);
    /* 輸入框深色背景 */
    color: var(--text-color);
    /* 輸入文字顏色 */
}

input::placeholder {
    color: var(--el-text-color-placeholder);
    /* 佔位符顏色 */
}

input:focus {
    outline: none;
    border-color: var(--accent-color);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent-color) 25%, transparent);
}





button {
    width: 100%;
    padding: 0.75rem;
    background: var(--accent-gradient);
    color: white;
    border: none;
    border-radius: var(--radius-pill);
    font-size: 1rem;
    cursor: pointer;
    box-shadow: var(--accent-glow);
    transition: filter 0.2s;
}

button:hover {
    filter: brightness(1.12);
}

button:disabled {
    filter: saturate(0.4) brightness(0.8);
    cursor: not-allowed;
}


.back-link {
    display: block;
    margin-top: 1rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.9rem;
    text-decoration: none;
}

.back-link:hover {
    color: var(--accent-color);
}

.error-message {
    color: var(--el-color-danger);
    margin-bottom: 1rem;
    text-align: center;
    font-size: 0.9rem;
}
</style>
