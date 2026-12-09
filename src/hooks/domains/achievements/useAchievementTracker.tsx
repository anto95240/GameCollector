import { useCallback, useEffect, useRef } from 'react'

import { isActiveTrophy } from '@/config/activeTrophies'
import { useAuth } from '@/context/AuthContext'
import { useApiAchievements } from '@/hooks/api/useApiAchievements'
import { evaluateAchievementCondition } from '@/utils/parsers/achievementParser'
import { readStoredUser } from '@/utils/userStorage'

export const useAchievementTracker = () => {
  const { user: authUser } = useAuth()
  const { unlockAchievement, getUserAchievements, getAllAchievements, getAchievementStats } =
    useApiAchievements()

  const processedRef = useRef<Set<string>>(new Set())
  const isCheckingRef = useRef(false)
  const pendingCheckRef = useRef(false)

  // Réinitialiser les trophées traités en mémoire lors d'un changement d'utilisateur
  useEffect(() => {
    processedRef.current.clear()
  }, [authUser?.id])

  const checkAchievements = useCallback(async () => {
    if (!authUser?.id) return

    if (isCheckingRef.current) {
      pendingCheckRef.current = true
      return
    }

    isCheckingRef.current = true
    try {
      // Nettoyage définitif de la dette technique pour tous les utilisateurs
      localStorage.removeItem('games_list_cache')

      const localMetrics = readStoredUser() || {}

      // Toujours rafraîchir les stats et les trophées débloqués pour éviter un cache obsolète
      const [backendStats, allAchievements, unlockedFromDb] = await Promise.all([
        getAchievementStats(true),
        getAllAchievements(),
        getUserAchievements(true),
      ])

      const stats = { ...localMetrics, ...backendStats }
      const alreadyUnlocked = new Set(
        (unlockedFromDb || []).map((ua: any) => ua.id_name).filter(Boolean)
      )

      for (const achievement of allAchievements || []) {
        const idName = achievement?.id_name
        if (!idName || !isActiveTrophy(idName)) continue

        // On passe si le trophée est déjà traité ou déjà débloqué
        if (processedRef.current.has(idName) || alreadyUnlocked.has(idName)) continue

        // Vérification de la condition avec les stats consolidées
        if (evaluateAchievementCondition(achievement, stats)) {
          try {
            const result = await unlockAchievement(idName)
            if (result?.success) {
              processedRef.current.add(idName)
              alreadyUnlocked.add(idName)

              if (!result.alreadyUnlocked) {
                // Déclencher la notification visuelle (Toast)
                window.dispatchEvent(
                  new CustomEvent('achievementUnlocked', {
                    detail: {
                      idName,
                      title: achievement.title,
                      description: achievement.description,
                      icon: achievement.icon,
                    },
                  })
                )
              }
            }
          } catch (error: any) {
            console.error(`[Achievement] Erreur déverrouillage ${idName}:`, error)
          }
        }
      }
    } catch (error: any) {
      console.error('[Achievement] Erreur générale Tracker:', error)
    } finally {
      isCheckingRef.current = false
      if (pendingCheckRef.current) {
        pendingCheckRef.current = false
        void checkAchievements()
      }
    }
  }, [
    authUser?.id,
    unlockAchievement,
    getUserAchievements,
    getAllAchievements,
    getAchievementStats,
  ])

  // Écouteurs d'événements + vérification à la connexion
  useEffect(() => {
    if (!authUser?.id) return

    void checkAchievements()

    const handleCheckAchievements = () => {
      void checkAchievements()
    }

    window.addEventListener('checkAchievements', handleCheckAchievements)

    return () => {
      window.removeEventListener('checkAchievements', handleCheckAchievements)
    }
  }, [authUser?.id, checkAchievements])

  return { checkAchievements }
}
