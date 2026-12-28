import { useEffect, useRef, useState } from 'react'

/** 画面が広い（Chromebook・投影）か */
export function useWide(): boolean {
  const query = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/** パソコンのキー操作。入力欄・つまみの上では、矢印キーなどを奪わない */
export function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map)
  ref.current = map
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el?.isContentEditable) return
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      const f = ref.current[key === ' ' ? 'Space' : key]
      if (!f) return
      // ボタンにフォーカスがあるときの Space は、ボタンを押す動作と重ならないようにする
      e.preventDefault()
      f()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}
