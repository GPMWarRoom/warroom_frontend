<template>
    <!-- 頁面上方的頁籤列（管理與設定、問題排查共用），v-model 為目前頁籤的 name -->
    <div class="page-tabbar">
        <button v-for="tab in tabs" :key="tab.name" type="button" class="page-tab"
            :class="{ 'is-active': active === tab.name }" @click="active = tab.name">
            <el-icon v-if="tab.icon"><component :is="tab.icon" /></el-icon>
            <span>{{ tab.label }}</span>
        </button>
    </div>
</template>
<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{
    tabs: readonly { name: string; label: string; icon?: Component }[]
}>()

const active = defineModel<string>({ required: true })
</script>
<style scoped>
.page-tabbar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    min-height: 36px;
}

.page-tab {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 12px;
    color: var(--text-color);
    background: transparent;
    border: 1px solid var(--tab-border-color);
    border-radius: var(--radius-pill);
    cursor: pointer;
    font-size: 14px;
    line-height: 32px;
    white-space: nowrap;
    transition: color 0.2s, box-shadow 0.2s;
}

.page-tab .el-icon {
    margin-right: 4px;
}

.page-tab:hover {
    color: var(--accent-color);
}

.page-tab.is-active,
.page-tab.is-active:hover {
    background: var(--accent-gradient);
    border-color: transparent;
    color: #fff;
    box-shadow: var(--accent-glow);
}
</style>
