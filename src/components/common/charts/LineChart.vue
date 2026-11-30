<template>
    <BaseChart
        ref="chartRef"
        v-if="options.series.length > 0"
        :options="options"
        @chartReady="handleChartReady"
    />
</template>

<script setup>
import BaseChart from './BaseChart.vue'
import { reactive, watch } from 'vue'
import { globalChartOptions } from '../../../utils/globalChartOptions.js'
  
const props = defineProps({
    datas: {
        type: Array,
        default: () => []
    },
    lineColor: {
        type: String,
        default: 'rgb(32, 160, 255)'
    },
    xAxisName: {
        type: String,
        default: '時間'
    },
    yAxisName: {
        type: String,
        default: '成功率'
    },
    title: {
        type: String,
        default: ''
    },
    width: {
        type: [String, Number],
        default: '100%'
    },
    height: {
        type: [String, Number],
        default: 300
    },
    tooltipFormatter: {
        type: [Function, String],
        default: null
    },
    // 次數類資料：y 軸刻度只顯示整數
    integerYAxis: {
        type: Boolean,
        default: false
    },
    // 時間軸可縮放：滑鼠滾輪縮放、拖曳平移，下方滑桿調整範圍
    zoomable: {
        type: Boolean,
        default: false
    }
})
  
const defaultColors = [
  'rgb(32, 160, 255)',  // 藍
  'rgb(255, 159, 64)',  // 橘
  'rgb(255, 99, 132)',  // 紅
  'rgb(255, 206, 86)',  // 黃
  'rgb(153, 102, 255)', // 紫
  'rgb(75, 192, 192)',  // 青
]
  // 確保是 reactive 才會更新圖表
const options = reactive(new globalChartOptions())

// 縮放範圍（%）：BaseChart 每次資料更新都會整份重設 option，記住使用者縮放的範圍，推播更新時不會跳回全部
const zoomRange = { start: 0, end: 100 }
const buildDataZoom = () => [
    { type: 'inside', xAxisIndex: [0], start: zoomRange.start, end: zoomRange.end },
    {
        type: 'slider',
        xAxisIndex: [0],
        start: zoomRange.start,
        end: zoomRange.end,
        height: 18,
        bottom: 8,
        borderColor: 'rgba(128, 138, 160, 0.35)',
        textStyle: { color: '#8a94a6' }
    }
]
if (props.zoomable) {
    options.dataZoom = buildDataZoom()
    options.grid = { ...options.grid, bottom: 40 } // 留位置給下方滑桿
}

const handleChartReady = (chart) => {
    if (!props.zoomable) return
    chart.on('datazoom', () => {
        const zoom = chart.getOption().dataZoom?.[0]
        if (zoom) {
            zoomRange.start = zoom.start
            zoomRange.end = zoom.end
        }
    })
}

watch(
() => props.datas,
(newDatas) => {
    if (props.tooltipFormatter) {
        options.tooltip.formatter = props.tooltipFormatter
    } else {
        delete options.tooltip.formatter
    }

    if (newDatas.length > 0) {
        options.title.text = props.title
        options.xAxis.name = props.xAxisName
        options.yAxis.name = props.yAxisName
        if (props.integerYAxis) {
            options.yAxis.minInterval = 1
        } else {
            delete options.yAxis.minInterval
        }
        options.xAxis.data = newDatas[0].xData
        if (props.zoomable) options.dataZoom = buildDataZoom()

        options.series = newDatas.map((item, index) => {
            const color = defaultColors[index % defaultColors.length]
            return {
            name: item.name,
            type: 'line',
            data: item.yData,
            smooth: false,
            lineStyle: { color },
            itemStyle: { color }
            }
        })
    } else {
        options.series = []
        options.xAxis.data = []
    }
  },
  { immediate: true, deep: true }
)
</script>

<style scoped lang="scss"></style>
  