/** 問題排查的軌跡線（同一條線同一個顏色；依狀態上色時一段狀態一條） */
export interface MapTrackLine {
    coords: [number, number][]
    color: string
}
