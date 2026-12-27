// 在首屏渲染前恢复配色，不启动网络请求或推演。
try {
  const choice = localStorage.getItem('hsr:theme')
  document.documentElement.dataset.theme =
    choice === 'dark' || (!choice && window.matchMedia('(prefers-color-scheme: dark)').matches)
      ? 'dark'
      : 'light'
} catch {}
