import { useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react'
import { View } from '@tarojs/components'
import './index.scss'

let nextId = 0

/** Fixed actions with a measured spacer so the last form field stays reachable. */
export default function ActionBar({ children, className = 'actions', hidden = false }: PropsWithChildren<{ className?: string; hidden?: boolean }>) {
  const [id] = useState(() => `page-actions-${++nextId}`)
  const [height, setHeight] = useState<number>()
  const [keyboard, setKeyboard] = useState(0)
  const frame = useRef<number>()

  useLayoutEffect(() => {
    if (hidden || typeof document === 'undefined') return
    let observer: ResizeObserver | undefined
    const measure = () => {
      const element = document.getElementById(id)
      if (!element) { frame.current = requestAnimationFrame(measure); return }
      const update = () => {
        const size = element.getBoundingClientRect().height
        if (size > 0) setHeight(size)
      }
      update()
      if (typeof ResizeObserver !== 'undefined') { observer = new ResizeObserver(update); observer.observe(element) }
    }
    measure()
    return () => { if (frame.current !== undefined) cancelAnimationFrame(frame.current); observer?.disconnect() }
  }, [id, hidden])

  useEffect(() => {
    if (hidden || typeof window === 'undefined' || !window.visualViewport) return
    const viewport = window.visualViewport
    const update = () => setKeyboard(viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0)
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => { viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [hidden])

  if (hidden) return null
  return <>
    <View className="action-bar__spacer" style={height ? { height: `${height}px` } : {}} />
    <View id={id} className="action-bar" style={{ bottom: `${keyboard}px`, ...(keyboard > 0 ? { paddingBottom: '12px' } : {}) }}>
      <View className={`action-bar__content ${className}`}>{children}</View>
    </View>
  </>
}
