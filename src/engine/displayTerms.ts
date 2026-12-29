// 在展示边界兼容旧快照。关卡说明参与缓存指纹，保留原数据和 clearAV 等字段名。
export const displayTerms = (s: string) =>
  s
    .replace(/(\d)AV\b/g, '$1 AV')
    .replace(/\bAV\b/g, '行动值')
    .replace(/行动值 +(?=[\u4e00-\u9fff])/g, '行动值')
