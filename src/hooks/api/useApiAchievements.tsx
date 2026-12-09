// src/hooks/api/useApiAchievements.tsx
import { ACTIVE_TROPHY_IDS } from '@/config/activeTrophies'
import { supabase } from '@/lib/supabase'
import CacheInvalidationService from '@/services/cacheInvalidationService'
import { isWishlistStatusName } from '@/utils/formatters'

import cacheManager from './utils/cacheManager'

const ACHIEVEMENTS_TTL = 5 * 60 * 1000

const getAllAchievements = async (forceRefresh = false) => {
  const cacheKey = `achievement:all`
  if (!forceRefresh) {
    const cached = cacheManager.get(cacheKey)
    if (cached) return cached
  }

  const { data, error } = await supabase
    .from('achievements')
    .select('*')
    .in('id_name', [...ACTIVE_TROPHY_IDS])
    .order('rarity')
  if (error) throw error

  cacheManager.set(cacheKey, data, ACHIEVEMENTS_TTL)
  return data
}

const getUserAchievements = async (forceRefresh = false) => {
  const cacheKey = `achievement:user:me`
  if (!forceRefresh) {
    const cached = cacheManager.get(cacheKey)
    if (cached) return cached
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return []

    const { data, error } = await supabase
      .from('user_achievements')
      .select('*, achievement:achievements(id_name, title, description, rarity)')
      .eq('user_id', user.id)
      .order('unlocked_at', { ascending: false })
    if (error) throw error

    // Aplatir pour garder la même structure qu'avant
    const mapped = (data ?? []).map((ua) => ({
      id_name: ua.achievement?.id_name,
      title: ua.achievement?.title,
      description: ua.achievement?.description,
      rarity: ua.achievement?.rarity,
      unlockedAt: ua.unlocked_at,
    }))
    cacheManager.set(cacheKey, mapped, ACHIEVEMENTS_TTL)
    return mapped
  } catch (error: any) {
    console.warn('[Achievement] Impossible de récupérer:', error.message)
    return []
  }
}

// Stats calculées côté client depuis les jeux
const getAchievementStats = async (forceRefresh = false) => {
  const cacheKey = `achievement:stats`
  if (!forceRefresh) {
    const cached = cacheManager.get(cacheKey)
    if (cached) return cached
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return {}

    const { data: games, error } = await supabase
      .from('games')
      .select('*, status:statuses(status_name)')
      .eq('user_id', user.id)
    if (error) throw error

    const gamesList = games ?? []

    const { data: history } = await supabase
      .from('recently_viewed')
      .select('game_id')
      .eq('user_id', user.id)

    const { data: filters } = await supabase
      .from('saved_filters')
      .select('id')
      .eq('user_id', user.id)

    const normalizeText = (v: any) =>
      String(v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()

    const hasValidRating = (note: any) =>
      note !== null && note !== undefined && String(note).trim() !== '' && Number(note) > 0

    const stats = {
      totalGames: gamesList.length,
      favoritesCount: gamesList.filter((g) => Boolean(g.is_favorite)).length,
      marioGames: gamesList.filter((g) => normalizeText(g.name).includes('mario')).length,
      totalPlayTime: gamesList.reduce((acc, g) => acc + (Number(g.playing_time) || 0), 0),
      reviewedGamesCount: gamesList.filter(
        (g) => hasValidRating(g.note) && String(g.comment || '').trim().length > 0
      ).length,
      completedGamesCount: gamesList.filter((g) => {
        const status = normalizeText(g.status?.status_name)
        return status.includes('termin') || status.includes('complet') || status.includes('finish')
      }).length,
      soonGamesCount: gamesList.filter(
        (g) => Boolean(g.is_soon) || isWishlistStatusName(g.status?.status_name || '')
      ).length,
      uniquePlatformsCount: new Set(gamesList.map((g) => g.platform_id).filter(Boolean)).size,
      uniqueGenresCount: new Set(gamesList.map((g) => g.genre_id).filter(Boolean)).size,
      retroGamesCount: gamesList.filter((g) => Number(g.year) > 0 && Number(g.year) < 2000).length,
      archivisteCount: gamesList.filter(
        (g) =>
          String(g.description || '').trim().length > 0 &&
          hasValidRating(g.note) &&
          String(g.comment || '').trim().length > 0 &&
          Number(g.year) > 0 &&
          Number(g.playing_time) > 0 &&
          String(g.developer || '').trim().length > 0 &&
          String(g.succes ?? '').trim().length > 0
      ).length,
      historyCount: history?.length ?? 0,
      savedFiltersCount: filters?.length ?? 0,
    }

    cacheManager.set(cacheKey, stats, ACHIEVEMENTS_TTL)
    return stats
  } catch (error: any) {
    console.warn('[Achievement Stats]', error.message)
    return {}
  }
}

const unlockAchievement = async (idName: string) => {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Non connecté')

  // Trouver l'achievement par id_name
  const { data: achievement, error: findError } = await supabase
    .from('achievements')
    .select('id')
    .eq('id_name', idName)
    .maybeSingle()
  if (findError) throw findError
  if (!achievement) {
    console.warn(`[Achievement] Trophée introuvable en BDD: ${idName}`)
    return { success: false, alreadyUnlocked: false, message: `Achievement '${idName}' not found` }
  }

  const { error } = await supabase
    .from('user_achievements')
    .insert({ user_id: user.id, achievement_id: achievement.id })

  // Ignorer les doublons (déjà débloqué)
  if (error) {
    if (error.code === '23505') {
      CacheInvalidationService.invalidateAchievementCaches()
      return {
        success: true,
        alreadyUnlocked: true,
        message: `Achievement '${idName}' already unlocked`,
      }
    }
    throw error
  }

  CacheInvalidationService.invalidateAchievementCaches()
  return { success: true, alreadyUnlocked: false, message: `Achievement '${idName}' unlocked` }
}

const achievementsApi = {
  getAllAchievements,
  getUserAchievements,
  unlockAchievement,
  getAchievementStats,
}

export const useApiAchievements = () => achievementsApi
