export type Rec = {
  id: number
  name: string
  data: Float32Array
  sampleRate: number
  /** トリガー記録なら、しきい値を超えた標本の位置 */
  triggerAt: number | null
  kind: 'trigger' | 'manual' | 'file'
  memo: string
  at: Date
}

export type Tab = 'setup' | 'record' | 'analyze'

export const kindLabel: Record<Rec['kind'], string> = { trigger: 'トリガー', manual: '手動', file: 'ファイル' }

export const timeLabel = (d: Date) => d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
