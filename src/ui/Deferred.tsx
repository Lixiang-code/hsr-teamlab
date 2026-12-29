import { useEffect, useState, type ComponentType } from 'react'

// 分页或弹窗按需加载。已取回的组件在重访时同步挂载，切页不等旧请求。
// 发布切换时旧资源可能已撤下，保留导航和当前草稿，不自动刷新。
export function deferred<P extends object>(load: () => Promise<ComponentType<P>>) {
  let component: ComponentType<P> | undefined
  return function Deferred(props: P) {
    const [View, setView] = useState(() => component)
    const [failed, fail] = useState(false)
    useEffect(() => {
      if (View) return
      let active = true
      load().then(
        (ready) => {
          component = ready
          if (active) setView(() => ready)
        },
        () => {
          if (active) fail(true)
        },
      )
      return () => {
        active = false
      }
    }, [View])
    if (View) return <View {...props} />
    if (!failed)
      return (
        <p role="status" className="hint">
          正在加载…
        </p>
      )
    return (
      <div role="alert" className="card">
        页面资源加载失败。请保存当前方案后刷新重试。
        <button type="button" className="link" onClick={() => location.reload()}>
          刷新页面
        </button>
      </div>
    )
  }
}
