import type { Recipe } from '../domain/types'
import type { RequestOptions } from './http'

export function recipeRequest<T>(options: RequestOptions, recipes: Recipe[], nextId: () => string): T {
  const { url, method = 'GET', params } = options
  const id = url.split('/')[2]
  if (method === 'GET' && !id) {
    return { items: recipes.filter(recipe => !params?.method || recipe.method === params.method) } as T
  }
  const data = options.data as Partial<Recipe>
  if (method === 'POST') {
    const now = new Date().toISOString()
    const recipe = { ...data, id: nextId(), createdAt: now, updatedAt: now } as Recipe
    recipes.unshift(recipe)
    return recipe as T
  }
  const index = recipes.findIndex(recipe => recipe.id === id)
  if (index < 0) throw new Error('找不到这个冲煮方案')
  if (method === 'PATCH') {
    recipes[index] = { ...recipes[index], ...data, updatedAt: new Date().toISOString() }
  }
  if (method === 'DELETE') {
    recipes.splice(index, 1)
    return { ok: true } as T
  }
  return recipes[index] as T
}
