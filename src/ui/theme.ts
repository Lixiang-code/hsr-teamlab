// 在首屏渲染前恢复配色，不启动网络请求或推演。
export function setTheme(theme: 'light' | 'dark', save = true) {
  document.documentElement.dataset.theme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#111625' : '#ffffff')
  if (save) {
    try {
      localStorage.setItem('hsr:theme', theme)
    } catch {}
  }
}
function initialTheme() {
  try {
    const saved = localStorage.getItem('hsr:theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch {}
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
setTheme(initialTheme(), false)
