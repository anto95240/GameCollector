import './AchievementToast.css'

import { useEffect, useState } from 'react'

interface AchievementToastItem {
  idName?: string
  title?: string
  description?: string
  icon?: string
}

const AchievementToast = () => {
  const [queue, setQueue] = useState<AchievementToastItem[]>([])

  useEffect(() => {
    const handleAchievementUnlock = (event: any) => {
      const { detail } = event
      if (!detail) return
      setQueue((prev) => [...prev, detail])
    }

    window.addEventListener('achievementUnlocked', handleAchievementUnlock)
    return () => window.removeEventListener('achievementUnlocked', handleAchievementUnlock)
  }, [])

  const current = queue[0] ?? null

  useEffect(() => {
    if (!current) return

    const timer = setTimeout(() => {
      setQueue((prev) => prev.slice(1))
    }, 3500)

    return () => clearTimeout(timer)
  }, [current])

  if (!current) return null

  return (
    <div className="achv-masterpiece" key={current.idName || current.title}>
      {/* Laser de scan cyber */}
      <div className="achv-laser-scan"></div>

      {/* Carte Statique (sans rotation) */}
      <div className="achv-card-static">
        <span className="achv-icon">{current.icon || '🏆'}</span>
      </div>

      {/* Textes OS */}
      <div className="achv-info-panel">
        <span className="achv-tag">SYSTÈME // ARCHIVE DÉVERROUILLÉE</span>
        <h3 className="achv-title">{current.title || 'Trophée'}</h3>
        <p className="achv-desc">
          {current.description || "Vous avez accompli quelque chose d'extraordinaire!"}
        </p>
      </div>
    </div>
  )
}

export default AchievementToast
