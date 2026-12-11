<template>
    <div ref="wrapRef" class="status-timeline">
        <canvas ref="canvasRef" :style="{ cursor: pointerCursor }" @pointerdown="onPointerDown" @pointermove="onPointerMove"
            @pointerup="onPointerUp" @pointercancel="onPointerUp" @pointerleave="onPointerLeave" @dblclick="onDblClick"
            @wheel.prevent="onWheel"></canvas>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import type { VehicleLogTrack } from '@/api/troubleshoot'
import { uiStatsStore } from '@/stores/UiStats'
import { buildStatusSpans, statusColor, formatClock, formatLogTime, type StatusSpan } from './trackUtils'

// 狀態時間軸：每台車一列，依狀態上色；下方細條為異常（橘＝警告、紅＝異常），空白為上報中斷。點擊或拖曳可跳到該時間
// 上半部只畫顯示範圍（viewStart～viewEnd），滾輪縮放；最下面的總覽列畫整段查詢範圍，框住目前的顯示範圍，
// 拖曳框可平移、拖曳框的左右邊可調整、在框外拖曳可重新框選、雙擊回到全部

const props = defineProps<{
    tracks: VehicleLogTrack[]
    /** 整段查詢範圍 */
    from: number
    to: number
    /** 目前顯示的範圍 */
    viewStart: number
    viewEnd: number
    cursor: number
    vehicleColors: Record<string, string>
}>()

const emit = defineEmits<{
    (e: 'seek', t: number): void
    /** 要求改變顯示範圍（父元件負責限制在查詢範圍內與最小寬度） */
    (e: 'view', start: number, end: number): void
}>()

const LABEL_W = 84
const AXIS_H = 20
const ROW_H = 24
const BAR_H = 14
const ALARM_H = 4
const RIGHT_PAD = 10
const NAV_GAP = 6
const NAV_H = 22
/** 總覽列框邊的可拖曳寬度（px） */
const EDGE_HIT = 6
const WHEEL_ZOOM = 1.25
const TICK_STEPS = [1e3, 2e3, 5e3, 1e4, 15e3, 3e4, 6e4, 12e4, 3e5, 6e5, 9e5, 18e5, 36e5, 72e5, 108e5, 216e5, 432e5, 864e5]
const WARN_COLOR = '#E6A23C'
const ALARM_COLOR = '#F56C6C'

type DragMode = 'seek' | 'pan' | 'left' | 'right' | 'select'

const uiStats = uiStatsStore()
const wrapRef = ref<HTMLDivElement>()
const canvasRef = ref<HTMLCanvasElement>()
const width = ref(0)
const hoverT = ref<number | null>(null)
const hoverMode = ref<DragMode | null>(null)
/** 拖曳中的動作（滑鼠游標樣式用） */
const dragMode = ref<DragMode | null>(null)
let drag: { mode: DragMode; startX: number; startT: number; viewStart: number; viewEnd: number; moved: boolean } | null = null
let staticLayer: HTMLCanvasElement | null = null
let resizeObserver: ResizeObserver | null = null

const spans = computed(() => props.tracks.map(track => ({ name: track.Name, spans: buildStatusSpans(track) })))
const rowsH = computed(() => Math.max(1, props.tracks.length) * ROW_H)
const navTop = computed(() => AXIS_H + rowsH.value + NAV_GAP)
const height = computed(() => navTop.value + NAV_H + 2)
const plotW = computed(() => Math.max(10, width.value - LABEL_W - RIGHT_PAD))
const viewSpan = computed(() => Math.max(1, props.viewEnd - props.viewStart))
const fullSpan = computed(() => Math.max(1, props.to - props.from))

/** 上半部（顯示範圍）的時間 ↔ x */
const xOf = (t: number) => LABEL_W + ((t - props.viewStart) / viewSpan.value) * plotW.value
const tOf = (x: number) => props.viewStart + ((x - LABEL_W) / plotW.value) * viewSpan.value
/** 總覽列（整段查詢範圍）的時間 ↔ x */
const navXOf = (t: number) => LABEL_W + ((t - props.from) / fullSpan.value) * plotW.value
const navTOf = (x: number) => props.from + ((x - LABEL_W) / plotW.value) * fullSpan.value

const CURSORS: Record<DragMode, string> = { seek: 'pointer', pan: 'grab', left: 'ew-resize', right: 'ew-resize', select: 'crosshair' }
const pointerCursor = computed(() => dragMode.value === 'pan' ? 'grabbing' : CURSORS[dragMode.value ?? hoverMode.value ?? 'seek'])

function textColor() {
    return canvasRef.value ? getComputedStyle(canvasRef.value).color : '#888'
}

/** 狀態區段、刻度與總覽列畫在離屏畫布，播放時只重畫游標 */
function renderStatic() {
    const dpr = window.devicePixelRatio || 1
    const w = width.value, h = height.value
    if (!w) return
    staticLayer = staticLayer || document.createElement('canvas')
    staticLayer.width = Math.round(w * dpr)
    staticLayer.height = Math.round(h * dpr)
    const ctx = staticLayer.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const fg = textColor()
    ctx.font = '11px "Sora", "Microsoft JhengHei", sans-serif'
    ctx.textBaseline = 'middle'

    // 時間刻度（顯示範圍）
    const step = TICK_STEPS.find(s => viewSpan.value / s <= plotW.value / 90) ?? TICK_STEPS[TICK_STEPS.length - 1]
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.28)'
    ctx.fillStyle = fg
    ctx.globalAlpha = 0.75
    ctx.lineWidth = 1
    for (let t = Math.ceil(props.viewStart / step) * step; t <= props.viewEnd; t += step) {
        const x = Math.round(xOf(t)) + 0.5
        ctx.beginPath()
        ctx.moveTo(x, AXIS_H - 4)
        ctx.lineTo(x, AXIS_H + rowsH.value)
        ctx.stroke()
        const label = step < 6e4 ? formatClock(t) : formatClock(t).slice(0, 5)
        ctx.textAlign = 'center'
        ctx.fillText(label, Math.min(Math.max(x, LABEL_W + 20), w - 24), AXIS_H / 2)
    }
    ctx.globalAlpha = 1

    spans.value.forEach((row, index) => {
        const top = AXIS_H + index * ROW_H
        ctx.textAlign = 'left'
        ctx.fillStyle = props.vehicleColors[row.name] || fg
        ctx.fillText(row.name, 4, top + BAR_H / 2 + 2, LABEL_W - 8)
        drawSpans(ctx, row.spans, top + 2)
    })

    renderNavigator(ctx, fg)
}

function drawSpans(ctx: CanvasRenderingContext2D, list: StatusSpan[], top: number) {
    for (const s of list) {
        if (s.end < props.viewStart || s.start > props.viewEnd) continue
        const x0 = Math.max(LABEL_W, xOf(s.start))
        const x1 = Math.min(LABEL_W + plotW.value, xOf(s.end))
        const w = Math.max(1, x1 - x0)
        ctx.fillStyle = statusColor(s.status)
        ctx.fillRect(x0, top, w, BAR_H)
        if (s.alarmLevel >= 0) {
            ctx.fillStyle = s.alarmLevel >= 1 ? ALARM_COLOR : WARN_COLOR
            ctx.fillRect(x0, top + BAR_H + 2, w, ALARM_H)
        }
    }
}

/** 總覽列：整段查詢範圍的狀態（每台車一條細線）＋目前顯示範圍的框 */
function renderNavigator(ctx: CanvasRenderingContext2D, fg: string) {
    const top = navTop.value
    const left = LABEL_W, right = LABEL_W + plotW.value
    ctx.fillStyle = fg
    ctx.globalAlpha = 0.6
    ctx.textAlign = 'left'
    ctx.fillText('總覽', 4, top + NAV_H / 2)
    ctx.globalAlpha = 1

    ctx.fillStyle = 'rgba(128, 128, 128, 0.12)'
    ctx.fillRect(left, top, plotW.value, NAV_H)
    const rows = spans.value.length || 1
    const lineH = Math.max(2, Math.min(8, (NAV_H - 4) / rows))
    const pad = (NAV_H - lineH * rows) / 2
    spans.value.forEach((row, index) => {
        const y = top + pad + index * lineH
        for (const s of row.spans) {
            const x0 = navXOf(s.start)
            ctx.fillStyle = statusColor(s.status)
            ctx.fillRect(x0, y, Math.max(1, navXOf(s.end) - x0), Math.max(1, lineH - 1))
        }
    })

    // 框外變暗、框線與左右把手
    const zoomed = props.viewStart > props.from || props.viewEnd < props.to
    const wx0 = Math.max(left, navXOf(props.viewStart)), wx1 = Math.min(right, navXOf(props.viewEnd))
    if (zoomed) {
        ctx.fillStyle = 'rgba(20, 24, 32, 0.45)'
        ctx.fillRect(left, top, wx0 - left, NAV_H)
        ctx.fillRect(wx1, top, right - wx1, NAV_H)
    }
    const accent = accentColor()
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    ctx.strokeRect(wx0 + 0.75, top + 0.75, Math.max(2, wx1 - wx0 - 1.5), NAV_H - 1.5)
    ctx.fillStyle = accent
    ctx.fillRect(wx0, top + NAV_H / 2 - 5, 3, 10)
    ctx.fillRect(wx1 - 3, top + NAV_H / 2 - 5, 3, 10)
}

function accentColor() {
    return getComputedStyle(document.documentElement).getPropertyValue('--accent-color').trim() || '#409EFF'
}

function draw() {
    const canvas = canvasRef.value
    if (!canvas || !width.value) return
    const dpr = window.devicePixelRatio || 1
    const w = width.value, h = height.value
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
        canvas.style.height = `${h}px`
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (staticLayer) ctx.drawImage(staticLayer, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    if (hoverT.value !== null && !drag) drawMarker(ctx, hoverT.value, 'rgba(128, 128, 128, 0.8)', false)
    const accent = accentColor()
    if (props.cursor >= props.viewStart && props.cursor <= props.viewEnd) drawMarker(ctx, props.cursor, accent, true)
    // 總覽列上的播放位置
    if (props.cursor >= props.from && props.cursor <= props.to) {
        const x = Math.round(navXOf(props.cursor)) + 0.5
        ctx.strokeStyle = accent
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(x, navTop.value)
        ctx.lineTo(x, navTop.value + NAV_H)
        ctx.stroke()
    }
}

function drawMarker(ctx: CanvasRenderingContext2D, t: number, color: string, bold: boolean) {
    const x = Math.round(xOf(t)) + 0.5
    ctx.strokeStyle = color
    ctx.lineWidth = bold ? 2 : 1
    ctx.beginPath()
    ctx.moveTo(x, AXIS_H - 2)
    ctx.lineTo(x, AXIS_H + rowsH.value)
    ctx.stroke()
    if (!bold) {
        // 滑鼠所在時間
        const label = formatClock(t)
        ctx.font = '11px "Sora", "Microsoft JhengHei", sans-serif'
        const tw = ctx.measureText(label).width + 8
        const lx = Math.min(Math.max(x - tw / 2, LABEL_W), width.value - tw)
        ctx.fillStyle = 'rgba(30, 34, 45, 0.9)'
        ctx.fillRect(lx, 1, tw, AXIS_H - 3)
        ctx.fillStyle = '#fff'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, lx + 4, AXIS_H / 2)
    }
}

function localPoint(e: PointerEvent | MouseEvent) {
    const rect = canvasRef.value!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

const inNavigator = (y: number) => y >= navTop.value - NAV_GAP / 2

/** 總覽列上這個位置要做什麼 */
function navModeAt(x: number): DragMode {
    const wx0 = navXOf(props.viewStart), wx1 = navXOf(props.viewEnd)
    // 框很窄時框內優先平移，左右邊只算框外側
    if (wx1 - wx0 < EDGE_HIT * 3) {
        if (x >= wx0 - 2 && x <= wx1 + 2) return 'pan'
        if (x >= wx0 - EDGE_HIT - 2 && x < wx0) return 'left'
        if (x > wx1 && x <= wx1 + EDGE_HIT + 2) return 'right'
        return 'select'
    }
    if (Math.abs(x - wx0) <= EDGE_HIT) return 'left'
    if (Math.abs(x - wx1) <= EDGE_HIT) return 'right'
    // 沒縮放時框就是整條，框內拖曳直接框選範圍
    const zoomed = props.viewStart > props.from || props.viewEnd < props.to
    return zoomed && x > wx0 && x < wx1 ? 'pan' : 'select'
}

function seekAt(x: number) {
    const t = Math.min(props.viewEnd, Math.max(props.viewStart, tOf(x)))
    emit('seek', Math.round(t))
}

function onPointerDown(e: PointerEvent) {
    const { x, y } = localPoint(e)
    if (x < LABEL_W - 4 || props.to <= props.from) return
    const mode: DragMode = inNavigator(y) ? navModeAt(x) : 'seek'
    drag = { mode, startX: x, startT: navTOf(x), viewStart: props.viewStart, viewEnd: props.viewEnd, moved: false }
    dragMode.value = mode
    canvasRef.value?.setPointerCapture(e.pointerId)
    if (mode === 'seek') seekAt(x)
    draw()
}

function onPointerMove(e: PointerEvent) {
    const { x, y } = localPoint(e)
    if (drag) {
        if (Math.abs(x - drag.startX) >= 3) drag.moved = true
        dragTo(x)
        return
    }
    const inPlot = x >= LABEL_W && x <= LABEL_W + plotW.value
    if (inPlot && inNavigator(y)) {
        hoverMode.value = navModeAt(x)
        hoverT.value = null
        setTitle('拖曳框可平移、拖曳左右邊可調整範圍、框外拖曳可重新框選；雙擊回到全部')
    } else {
        hoverMode.value = null
        hoverT.value = inPlot && y < AXIS_H + rowsH.value ? tOf(x) : null
        setTitle(hoverT.value !== null ? `${formatLogTime(hoverT.value)}（滾輪可縮放時間範圍）` : '')
    }
    draw()
}

function setTitle(text: string) {
    if (canvasRef.value && canvasRef.value.title !== text) canvasRef.value.title = text
}

function dragTo(x: number) {
    if (!drag) return
    const t = navTOf(x)
    const dt = t - drag.startT
    switch (drag.mode) {
        case 'seek':
            seekAt(x)
            break
        case 'pan':
            emit('view', drag.viewStart + dt, drag.viewEnd + dt)
            break
        case 'left':
            emit('view', Math.min(t, drag.viewEnd), drag.viewEnd)
            break
        case 'right':
            emit('view', drag.viewStart, Math.max(t, drag.viewStart))
            break
        case 'select':
            if (drag.moved) emit('view', Math.min(drag.startT, t), Math.max(drag.startT, t))
            break
    }
}

let clickTimer = 0

function onPointerUp(e: PointerEvent) {
    // 在框外點一下（沒拖曳）：框移到點的位置，寬度不變。稍等一下，雙擊（回到全部）時才不會先移動
    if (drag?.mode === 'select' && !drag.moved) {
        const half = (drag.viewEnd - drag.viewStart) / 2
        const center = drag.startT
        clearTimeout(clickTimer)
        clickTimer = window.setTimeout(() => emit('view', center - half, center + half), 250)
    }
    drag = null
    dragMode.value = null
    if (canvasRef.value?.hasPointerCapture(e.pointerId)) canvasRef.value.releasePointerCapture(e.pointerId)
    draw()
}

function onPointerLeave() {
    if (drag) return
    hoverT.value = null
    hoverMode.value = null
    draw()
}

function onDblClick(e: MouseEvent) {
    if (!inNavigator(localPoint(e).y)) return
    clearTimeout(clickTimer)
    emit('view', props.from, props.to)
}

/** 滾輪：上下縮放（以滑鼠所在時間為中心）；左右或按住 Shift 平移 */
function onWheel(e: WheelEvent) {
    if (props.to <= props.from) return
    const { x, y } = localPoint(e)
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY)
    if (horizontal || e.shiftKey) {
        const delta = horizontal ? e.deltaX : e.deltaY
        const shift = Math.sign(delta) * viewSpan.value * 0.1
        emit('view', props.viewStart + shift, props.viewEnd + shift)
        return
    }
    if (!e.deltaY) return
    const factor = e.deltaY > 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM
    const inPlot = x >= LABEL_W && x <= LABEL_W + plotW.value && !inNavigator(y)
    const anchor = inPlot ? tOf(x) : (props.viewStart + props.viewEnd) / 2
    emit('view', anchor - (anchor - props.viewStart) * factor, anchor + (props.viewEnd - anchor) * factor)
}

watch([spans, () => props.from, () => props.to, () => props.viewStart, () => props.viewEnd, () => props.vehicleColors,
    width, () => uiStats.theme], () => {
    renderStatic()
    draw()
}, { deep: false })
watch(() => props.cursor, draw)

onMounted(() => {
    resizeObserver = new ResizeObserver(entries => {
        width.value = Math.floor(entries[0].contentRect.width)
    })
    if (wrapRef.value) resizeObserver.observe(wrapRef.value)
})

onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    clearTimeout(clickTimer)
})
</script>
<style scoped>
.status-timeline {
    width: 100%;
    color: var(--text-color);
}

canvas {
    display: block;
    width: 100%;
    touch-action: none;
}
</style>
