// 匯出圖片共用：用 canvas 畫圖時的字型、文字截斷與換行、圓角矩形、輸出 PNG

export const CANVAS_FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Sora", sans-serif'

/** 瀏覽器 canvas 的高度上限約 32767，留一點餘裕 */
const MAX_SIDE = 30_000

/** 小圖用 2 倍解析度比較清楚；大圖維持 1 倍，避免超過瀏覽器 canvas 上限 */
export const chooseScale = (width: number, height: number) =>
    width * height * 4 <= 48_000_000 && Math.max(width, height) * 2 <= MAX_SIDE ? 2 : 1

/** 建立指定大小（CSS 像素）的 canvas，回傳已依解析度縮放好的 context */
export async function createCanvas(width: number, height: number) {
    if (Math.max(width, height) > MAX_SIDE) throw new Error('圖片太大，請分開匯出')
    if (document.fonts?.ready) await document.fonts.ready
    const scale = chooseScale(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('瀏覽器不支援產生圖片')
    ctx.scale(scale, scale)
    ctx.textBaseline = 'alphabetic'
    return { canvas, ctx }
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('產生圖片失敗'))), 'image/png'))
}

/** 超過寬度時截斷並加上「…」 */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (maxWidth <= 0) return ''
    if (ctx.measureText(text).width <= maxWidth) return text
    let result = text
    while (result && ctx.measureText(`${result}…`).width > maxWidth) result = result.slice(0, -1)
    return `${result}…`
}

/** 英數字、底線等連在一起的字（例如 CS_0、READY、192.168.0.1）換行時盡量不拆開 */
// 用 RegExp 建構：專案的 TypeScript target 不允許 s、u 旗標的字面寫法，但瀏覽器都支援
const WORD = new RegExp(String.raw`[A-Za-z0-9_.\-/#]+|\n|[^\S\n]+|.`, 'gsu')

/**
 * 依寬度換行：中文逐字斷行，英數字整個字一起換行（單一個字比整行還寬時才拆開），
 * 超過行數時最後一行加「…」
 */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
    const lines: string[] = []
    let line = ''
    const push = () => {
        lines.push(line.trimEnd())
        line = ''
    }
    for (const token of text.match(WORD) ?? []) {
        if (token === '\n') {
            push()
            continue
        }
        if (!line && /^\s+$/.test(token)) continue // 行首不留空白
        if (ctx.measureText(line + token).width <= maxWidth) {
            line += token
            continue
        }
        if (line) push()
        if (/^\s+$/.test(token)) continue
        if (ctx.measureText(token).width <= maxWidth) {
            line = token
            continue
        }
        // 單一個字太長：逐字拆開
        for (const ch of Array.from(token)) {
            if (line && ctx.measureText(line + ch).width > maxWidth) push()
            line += ch
        }
    }
    if (line) push()
    if (lines.length <= maxLines) return lines
    const shown = lines.slice(0, maxLines)
    shown[maxLines - 1] = fitText(ctx, shown[maxLines - 1] + lines[maxLines], maxWidth)
    return shown
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    const radius = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + w, y, x + w, y + h, radius)
    ctx.arcTo(x + w, y + h, x, y + h, radius)
    ctx.arcTo(x, y + h, x, y, radius)
    ctx.arcTo(x, y, x + w, y, radius)
    ctx.closePath()
}

/** 讓瀏覽器下載檔案 */
export function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 檔名不能用的字元換成底線 */
export const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '_').trim() || '場域'
