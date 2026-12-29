// 只在当前标签页内保留筛选。浏览器后退时 location 已变化，所以修改筛选时就要记录。
export const sectionSearch = new Map<number, string>()
export function rememberQuery(page: number, url: URL) {
  history.replaceState(history.state, '', url)
  sectionSearch.set(page, url.search)
}
