import { createContext, useCallback, useContext, useEffect, useState } from 'react'

export interface ThemePreset {
  isDark: boolean
  defaultColor: string
  label: string
}

export const SEASONAL_THEME_KEYS = [
  'halloween',
  'christmas',
  'spring',
  'easter',
  'summer',
  'winter',
  'autumn',
  'chandeleur',
  'epiphanie',
] as const

export const PRESETS: Record<string, ThemePreset> = {
  'neon-night': { isDark: true, defaultColor: '#5af2ff', label: 'Neon Night' },
  arctic: { isDark: false, defaultColor: '#2c8fff', label: 'Arctic Day' },
  cyberpunk: { isDark: true, defaultColor: '#fde047', label: 'Cyberpunk' },
  dracula: { isDark: true, defaultColor: '#ef4444', label: 'Dracula' },
  abyss: { isDark: true, defaultColor: '#06b6d4', label: 'Abyss' },
  dune: { isDark: false, defaultColor: '#f97316', label: 'Dune' },
  amethyst: { isDark: true, defaultColor: '#8b5cf6', label: 'Amethyst' },
  halloween: { isDark: true, defaultColor: '#ff7b1c', label: 'Halloween' },
  christmas: { isDark: true, defaultColor: '#dc2626', label: 'Noël' },
  spring: { isDark: false, defaultColor: '#ec4899', label: 'Printemps' },
  easter: { isDark: false, defaultColor: '#a855f7', label: 'Pâques' },
  summer: { isDark: false, defaultColor: '#0ea5e9', label: 'Été' },
  winter: { isDark: true, defaultColor: '#7dd3fc', label: 'Hiver' },
  autumn: { isDark: true, defaultColor: '#ea580c', label: 'Automne' },
  chandeleur: { isDark: false, defaultColor: '#d97706', label: 'Chandeleur' },
  epiphanie: { isDark: true, defaultColor: '#facc15', label: 'Galette des Rois' },
}

export const normalizePresetKey = (raw: string | null | undefined): string => {
  if (!raw) return 'neon-night'
  const cleaned = raw.trim()
  if (cleaned === 'neon_night') return 'neon-night'
  if (cleaned === 'arctic_day' || cleaned === 'light') return 'arctic'
  return PRESETS[cleaned] ? cleaned : 'neon-night'
}

interface ThemeContextType {
  isDark: boolean
  activePreset: string
  setPreset: (preset: string) => void
  toggleTheme: () => void
  isLoadingSync: boolean
  setIsPreviewMode: (val: boolean) => void
  customAccentColor: string | null
  setCustomAccentColor: (color: string | null) => void
}

const ThemeContext = createContext<ThemeContextType | null>(null)

const readInitialPreset = (): string => {
  try {
    const v1Stored = localStorage.getItem('theme-preset')
    if (v1Stored) return normalizePresetKey(v1Stored)

    const v2Stored = localStorage.getItem('gc_equipped_theme')
    if (v2Stored) {
      const parsed = JSON.parse(v2Stored)
      return normalizePresetKey(typeof parsed === 'string' ? parsed : null)
    }
  } catch {
    // Fallback to default preset
  }
  return 'neon-night'
}

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const [activePreset, setActivePreset] = useState<string>(readInitialPreset)
  const [isPreviewMode, setIsPreviewMode] = useState(false)
  const [customAccentColor, setCustomAccentColor] = useState<string | null>(() => {
    return (
      localStorage.getItem('theme-accent') || localStorage.getItem('gc_custom_accent_color') || null
    )
  })

  const isDark = PRESETS[activePreset]?.isDark ?? true
  const isSeasonal = (SEASONAL_THEME_KEYS as readonly string[]).includes(activePreset)

  useEffect(() => {
    if (!isPreviewMode) {
      const themeMode = isDark ? 'dark' : 'light'
      document.documentElement.setAttribute('data-theme', themeMode)
      document.documentElement.setAttribute('data-preset', activePreset)
      document.body.setAttribute('data-theme', themeMode)
      document.body.setAttribute('data-preset', activePreset)
    }

    localStorage.setItem('theme-preset', activePreset)
    localStorage.setItem('gc_equipped_theme', JSON.stringify(activePreset))
  }, [isDark, activePreset, isPreviewMode])

  useEffect(() => {
    const effectiveAccent = isSeasonal ? null : customAccentColor

    if (effectiveAccent) {
      document.documentElement.style.setProperty('--custom-accent', effectiveAccent)
      document.body.style.setProperty('--custom-accent', effectiveAccent)
      document.body.classList.add('has-custom-accent')
      localStorage.setItem('theme-accent', effectiveAccent)
      localStorage.setItem('gc_custom_accent_color', effectiveAccent)
    } else {
      document.documentElement.style.removeProperty('--custom-accent')
      document.body.style.removeProperty('--custom-accent')
      document.body.classList.remove('has-custom-accent')
      if (!customAccentColor) {
        localStorage.removeItem('theme-accent')
        localStorage.removeItem('gc_custom_accent_color')
      }
    }
  }, [customAccentColor, isSeasonal])

  const setPreset = useCallback((preset: string) => {
    const normalized = normalizePresetKey(preset)
    if (PRESETS[normalized]) {
      setActivePreset(normalized)
      setCustomAccentColor(null)
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setPreset(isDark ? 'arctic' : 'neon-night')
  }, [isDark, setPreset])

  return (
    <ThemeContext.Provider
      value={{
        isDark,
        activePreset,
        setPreset,
        toggleTheme,
        isLoadingSync: false,
        setIsPreviewMode,
        customAccentColor,
        setCustomAccentColor,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error("useTheme doit être utilisé à l'intérieur d'un ThemeProvider")
  }
  return context
}
