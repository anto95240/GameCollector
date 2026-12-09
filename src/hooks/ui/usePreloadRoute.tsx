import { useCallback } from 'react'

// Map of route paths to their dynamic import functions
const routeImports: Record<string, () => Promise<unknown>> = {
  '/dashboard': () => import('@/screens/Dashboard'),
  '/categories': () => import('@/screens/Category'),
  '/list': () => import('@/screens/Liste'),
  '/profile': () => import('@/screens/Profile'),
  '/statistics': () => import('@/screens/Statistique'),
  '/trophies': () => import('@/screens/Trophees'),
  '/settings': () => import('@/screens/Settings'),
  '/game/add-edit-game': () => import('@/screens/AddEditGame'),
  '/login': () => import('@/screens/Login'),
  '/register': () => import('@/screens/Register'),
}

export function usePreloadRoute() {
  const preloadRoute = useCallback((path: string) => {
    if (!path) return

    const loader = routeImports[path]
    if (loader) {
      loader().catch((err: unknown) => console.warn('Preload failed for', path, err))
    } else if (path.startsWith('/game/') && path !== '/game/add-edit-game') {
      import('@/screens/Detail').catch((err: unknown) =>
        console.warn('Preload failed for detail', err)
      )
    }
  }, [])

  return { preloadRoute }
}
