<template>
    <el-dialog :model-value="modelValue" title="編輯 Hub" width="440px" append-to-body :close-on-click-modal="false"
        @update:model-value="emit('update:modelValue', $event)" @open="reset" @opened="nameInput?.focus()">
        <el-form ref="formRef" :model="form" :rules="rules" label-width="80px" @submit.prevent="save">
            <el-form-item label="名稱" prop="Name">
                <el-input ref="nameInput" v-model="form.Name" :maxlength="HUB_NAME_MAX" show-word-limit />
            </el-form-item>
            <el-form-item label="安裝位置" prop="Location">
                <el-input v-model="form.Location" :maxlength="HUB_LOCATION_MAX" show-word-limit
                    placeholder="選填，例如：機台 A 控制箱" @keyup.enter="save" />
            </el-form-item>
        </el-form>
        <template #footer>
            <el-button @click="emit('update:modelValue', false)">取消</el-button>
            <el-button type="primary" :loading="saving" @click="save">儲存</el-button>
        </template>
    </el-dialog>
</template>
<script setup lang="ts">
import { ref, reactive } from 'vue'
import { ElMessage, type FormInstance, type FormRules, type InputInstance } from 'element-plus'
import { updateHub, HUB_NAME_MAX, HUB_LOCATION_MAX, type Hub, type HubBoard } from '@/api/hub'
import { errorMessage } from '@/utils/http'

const props = defineProps<{
    modelValue: boolean
    schema: string
    hub: Hub | null
}>()

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void
    (e: 'saved', board: HubBoard): void
}>()

const formRef = ref<FormInstance>()
const nameInput = ref<InputInstance>()
const saving = ref(false)
const form = reactive({ Name: '', Location: '' })

const rules: FormRules = {
    Name: [{
        trigger: ['blur', 'change'],
        validator: (_rule, value: string, callback) =>
            (value || '').trim() ? callback() : callback(new Error('請輸入 Hub 名稱'))
    }]
}

function reset() {
    form.Name = props.hub?.Name ?? ''
    form.Location = props.hub?.Location ?? ''
    formRef.value?.clearValidate()
}

async function save() {
    if (saving.value || !props.schema || !props.hub) return
    try {
        await formRef.value?.validate()
    } catch {
        return
    }
    saving.value = true
    try {
        const board = await updateHub(props.schema, props.hub.Id, form.Name.trim(), form.Location.trim())
        ElMessage.success(`已儲存 ${form.Name.trim()}`)
        emit('saved', board)
        emit('update:modelValue', false)
    } catch (err) {
        ElMessage.error(`儲存失敗：${errorMessage(err)}`)
    } finally {
        saving.value = false
    }
}
</script>
