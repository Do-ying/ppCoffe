import { useQuery } from '@tanstack/react-query'
import { api } from '../services'
import { FLAVOR_CATEGORIES } from '../domain/flavor'

/** 轮盘、标签、AI 回填与品鉴共用一份可编辑词库。 */
export function useFlavorCatalog() {
  const query = useQuery({ queryKey: ['flavor-wheel'], queryFn: api.flavorWheel })
  return { ...query, categories: query.data?.categories?.length ? query.data.categories : FLAVOR_CATEGORIES }
}
