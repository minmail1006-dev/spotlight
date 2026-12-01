import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { logEvent } from './log'
import { supabase } from './supabase'
import type { Profile } from './types'

type AuthState = {
  session: Session | null
  profile: Profile | null
  loading: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null)
      return
    }
    const { data, error } = await supabase.rpc('get_my_profile')
    if (error) {
      console.error('Could not load profile:', error.message)
      setProfile(null)
      return
    }
    setProfile(data as Profile | null)
  }, [])

  useEffect(() => {
    let started = false
    const cacheFacebookToken = (current: Session | null) => {
      try {
        if (current?.provider_token) {
          window.sessionStorage.setItem('spotlight-facebook-provider-token', current.provider_token)
        }
        if (!current) window.sessionStorage.removeItem('spotlight-facebook-provider-token')
      } catch {
        // Friend discovery can ask the user to reconnect if browser storage is unavailable.
      }
    }
    supabase.auth.getSession().then(async ({ data }) => {
      cacheFacebookToken(data.session)
      setSession(data.session)
      await loadProfile(data.session?.user.id)
      setLoading(false)
      if (data.session && !started) {
        started = true
        logEvent('session_start')
      }
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      cacheFacebookToken(s)
      setSession(s)
      // Defer the query so it does not run inside the auth callback
      setTimeout(() => loadProfile(s?.user.id), 0)
      if (event === 'SIGNED_IN' && !started) {
        started = true
        setTimeout(() => logEvent('session_start'), 0)
      }
      if (event === 'SIGNED_OUT') {
        started = false
        cacheFacebookToken(null)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const value: AuthState = {
    session,
    profile,
    loading,
    refreshProfile: () => loadProfile(session?.user.id),
    signOut: async () => {
      await logEvent('sign_out')
      await supabase.auth.signOut()
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}
