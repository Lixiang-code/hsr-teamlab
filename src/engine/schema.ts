import { z } from 'zod'

// 浏览器在创建首个配置校验器前禁用动态代码生成，与站点的内容安全策略一致。
z.config({ jitless: true })
export { z }
