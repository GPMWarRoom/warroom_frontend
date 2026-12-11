import type { Hub, HubBoard, HubPort } from '@/api/hub'
import { buildDeviceMap, portState, type PortState } from './hubBoard'
import { CANVAS_FONT as FONT, canvasToPng, createCanvas, fitText, roundRect, wrapLines } from '@/utils/canvas'

// 網路 Hub 匯出成一張 PNG：不論幾台 Hub 都畫在同一張圖（台數多時分 2～3 欄）。
// 直接用 canvas 畫，版面固定為適合列印、分享的淺色樣式，不受畫面主題影響。

const COLORS = {
    background: '#ffffff',
    text: '#1f2937',
    muted: '#6b7280',
    card: '#f8fafc',
    cardBorder: '#dbe2ea',
    faceplate: '#e9eef5',
    portFree: '#ffffff',
    portFreeBorder: '#cbd5e1',
    ledOff: '#cbd5e1',
    ok: '#15803d',
    full: '#dc2626'
}

const STATE_COLORS: Record<PortState, { fill: string; border: string }> = {
    equipment: { fill: '#dbeafe', border: '#2563eb' },
    manual: { fill: '#dcfce7', border: '#16a34a' },
    stale: { fill: '#fee2e2', border: '#dc2626' }
}

const LEGEND: { label: string; fill: string; border: string }[] = [
    { label: '設備總表帶入', ...STATE_COLORS.equipment },
    { label: '手動登記', ...STATE_COLORS.manual },
    { label: '設備總表已無此 IP', ...STATE_COLORS.stale },
    { label: '空', fill: COLORS.portFree, border: COLORS.portFreeBorder }
]

// 版面（CSS 像素，實際畫的時候再乘上 scale）
const PAD = 32
const HEADER_H = 104
const PORTS_PER_ROW = 8
const PORT_W = 128
const PORT_H = 84
const PORT_GAP = 8
const FACE_PAD = 12
const HUB_HEAD_H = 40
const HUB_GAP = 20

export interface HubImageInfo {
    title: string
    /** 標題下方的說明，例如匯出時間 */
    subtitle: string
}

export async function renderHubBoardImage(board: HubBoard, info: HubImageInfo): Promise<Blob> {
    const portRows = Math.ceil(board.PortsPerHub / PORTS_PER_ROW)
    const hubW = FACE_PAD * 2 + PORTS_PER_ROW * PORT_W + (PORTS_PER_ROW - 1) * PORT_GAP
    const hubH = HUB_HEAD_H + FACE_PAD * 2 + portRows * PORT_H + (portRows - 1) * PORT_GAP + 8
    const hubCount = board.Hubs.length
    const columns = hubCount <= 4 ? 1 : hubCount <= 24 ? 2 : 3
    const hubRows = Math.max(1, Math.ceil(hubCount / columns))

    const width = PAD * 2 + columns * hubW + (columns - 1) * HUB_GAP
    const height = PAD * 2 + HEADER_H + hubRows * hubH + (hubRows - 1) * HUB_GAP
    const { canvas, ctx } = await createCanvas(width, height)

    ctx.fillStyle = COLORS.background
    ctx.fillRect(0, 0, width, height)

    drawHeader(ctx, board, info, width)

    const devices = buildDeviceMap(board)
    board.Hubs.forEach((hub, index) => {
        const col = index % columns
        const row = Math.floor(index / columns)
        const x = PAD + col * (hubW + HUB_GAP)
        const y = PAD + HEADER_H + row * (hubH + HUB_GAP)
        drawHub(ctx, hub, board.PortsPerHub, x, y, hubW, hubH, port => portState(port, devices))
    })

    return await canvasToPng(canvas)
}

function drawHeader(ctx: CanvasRenderingContext2D, board: HubBoard, info: HubImageInfo, width: number) {
    const total = board.Hubs.length * board.PortsPerHub
    const used = board.Hubs.reduce((sum, hub) => sum + hub.Ports.length, 0)

    ctx.fillStyle = COLORS.text
    ctx.font = `700 24px ${FONT}`
    ctx.fillText(fitText(ctx, info.title, width - PAD * 2), PAD, PAD + 24)

    ctx.fillStyle = COLORS.muted
    ctx.font = `14px ${FONT}`
    const summary = `${board.PortsPerHub} port 無網管　Hub ${board.Hubs.length} 台　使用中 ${used} / ${total} port　剩餘 ${total - used} port`
    ctx.fillText(fitText(ctx, `${summary}　${info.subtitle}`, width - PAD * 2), PAD, PAD + 52)

    // 圖例
    let x = PAD
    const y = PAD + 76
    ctx.font = `13px ${FONT}`
    LEGEND.forEach(item => {
        roundRect(ctx, x, y - 11, 14, 14, 3)
        ctx.fillStyle = item.fill
        ctx.fill()
        ctx.strokeStyle = item.border
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = COLORS.text
        ctx.fillText(item.label, x + 20, y)
        x += 20 + ctx.measureText(item.label).width + 24
    })
}

function drawHub(
    ctx: CanvasRenderingContext2D, hub: Hub, portsPerHub: number,
    x: number, y: number, w: number, h: number, stateOf: (port: HubPort) => PortState
) {
    // 卡片
    roundRect(ctx, x, y, w, h, 12)
    ctx.fillStyle = COLORS.card
    ctx.fill()
    ctx.strokeStyle = COLORS.cardBorder
    ctx.lineWidth = 1
    ctx.stroke()

    // 名稱、安裝位置、剩餘 port
    const free = portsPerHub - hub.Ports.length
    const freeText = `剩 ${free} / ${portsPerHub}`
    ctx.font = `600 13px ${FONT}`
    const freeW = ctx.measureText(freeText).width + 20
    roundRect(ctx, x + w - FACE_PAD - freeW, y + 10, freeW, 22, 11)
    ctx.strokeStyle = free ? COLORS.ok : COLORS.full
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = free ? COLORS.ok : COLORS.full
    ctx.fillText(freeText, x + w - FACE_PAD - freeW + 10, y + 26)

    ctx.fillStyle = COLORS.text
    ctx.font = `700 16px ${FONT}`
    const nameMax = w - FACE_PAD * 2 - freeW - 16
    const name = fitText(ctx, hub.Name, nameMax)
    ctx.fillText(name, x + FACE_PAD, y + 27)
    if (hub.Location) {
        const nameW = ctx.measureText(name).width
        ctx.fillStyle = COLORS.muted
        ctx.font = `13px ${FONT}`
        ctx.fillText(fitText(ctx, hub.Location, nameMax - nameW - 12), x + FACE_PAD + nameW + 12, y + 27)
    }

    // 面板
    const faceX = x + FACE_PAD / 2
    const faceY = y + HUB_HEAD_H
    roundRect(ctx, faceX, faceY, w - FACE_PAD, h - HUB_HEAD_H - 8, 8)
    ctx.fillStyle = COLORS.faceplate
    ctx.fill()

    const ports = new Map(hub.Ports.map(port => [port.PortNo, port]))
    for (let no = 1; no <= portsPerHub; no++) {
        const index = no - 1
        const px = x + FACE_PAD + (index % PORTS_PER_ROW) * (PORT_W + PORT_GAP)
        const py = faceY + FACE_PAD / 2 + Math.floor(index / PORTS_PER_ROW) * (PORT_H + PORT_GAP)
        drawPort(ctx, no, ports.get(no) ?? null, px, py, stateOf)
    }
}

function drawPort(
    ctx: CanvasRenderingContext2D, no: number, port: HubPort | null,
    x: number, y: number, stateOf: (port: HubPort) => PortState
) {
    const colors = port ? STATE_COLORS[stateOf(port)] : { fill: COLORS.portFree, border: COLORS.portFreeBorder }
    roundRect(ctx, x, y, PORT_W, PORT_H, 6)
    ctx.fillStyle = colors.fill
    ctx.fill()
    ctx.strokeStyle = colors.border
    ctx.lineWidth = port ? 1.5 : 1
    ctx.stroke()

    // port 編號與燈號
    ctx.fillStyle = COLORS.text
    ctx.font = `700 13px ${FONT}`
    ctx.fillText(String(no), x + 8, y + 17)
    roundRect(ctx, x + PORT_W - 24, y + 8, 16, 5, 2)
    ctx.fillStyle = port ? colors.border : COLORS.ledOff
    ctx.fill()

    const innerW = PORT_W - 16
    if (!port) {
        ctx.fillStyle = COLORS.muted
        ctx.font = `13px ${FONT}`
        const text = '空'
        ctx.fillText(text, x + (PORT_W - ctx.measureText(text).width) / 2, y + PORT_H / 2 + 10)
        return
    }

    // 用途（最多兩行）與 IP
    ctx.font = `12px ${FONT}`
    ctx.fillStyle = port.Purpose ? COLORS.text : COLORS.muted
    wrapLines(ctx, port.Purpose || '使用中', innerW, 2).forEach((line, i) => ctx.fillText(line, x + 8, y + 36 + i * 16))
    if (port.IP) {
        ctx.font = `11px ${FONT}`
        ctx.fillStyle = COLORS.muted
        ctx.fillText(fitText(ctx, port.IP, innerW), x + 8, y + PORT_H - 9)
    }
}
