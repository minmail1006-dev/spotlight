import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { Avatar, useToast } from './ui'
import { errorMessage, supabase } from '../lib/supabase'
import { logEvent } from '../lib/log'

type FacebookMatch = {
  id: string
  display_name: string
  username: string
  avatar_id?: string | null
}

type FacebookPermission = { permission: string; status: string }
type FacebookLoginResponse = {
  authResponse?: { accessToken: string; userID: string } | null
}
type FacebookSdk = {
  init(options: { appId: string; cookie: boolean; xfbml: boolean; version: string }): void
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: { scope: string; auth_type: 'rerequest'; return_scopes: boolean },
  ): void
  api(path: string, callback: (response: { data?: FacebookPermission[]; error?: { message?: string } }) => void): void
}

declare global {
  interface Window {
    FB?: FacebookSdk
    fbAsyncInit?: () => void
  }
}

const FACEBOOK_APP_ID = '2191244821521250'
let facebookSdkPromise: Promise<FacebookSdk> | null = null

function loadFacebookSdk(): Promise<FacebookSdk> {
  if (window.FB) return Promise.resolve(window.FB)
  if (facebookSdkPromise) return facebookSdkPromise

  facebookSdkPromise = new Promise<FacebookSdk>((resolve, reject) => {
    window.fbAsyncInit = () => {
      if (!window.FB) {
        reject(new Error('Facebook could not initialise. Please try again.'))
        return
      }
      window.FB.init({
        appId: FACEBOOK_APP_ID,
        cookie: true,
        xfbml: false,
        version: 'v27.0',
      })
      resolve(window.FB)
    }

    const existing = document.getElementById('facebook-jssdk')
    if (!existing) {
      const script = document.createElement('script')
      script.id = 'facebook-jssdk'
      script.async = true
      script.defer = true
      script.crossOrigin = 'anonymous'
      script.src = 'https://connect.facebook.net/en_US/sdk.js'
      script.onerror = () => reject(new Error('Facebook login could not load. Check your connection and try again.'))
      document.head.appendChild(script)
    }
  }).catch((error) => {
    facebookSdkPromise = null
    throw error
  })

  return facebookSdkPromise!
}

function requestFacebookFriendToken(): Promise<string> {
  return loadFacebookSdk().then((facebook) => new Promise((resolve, reject) => {
    facebook.login((loginResponse) => {
      const accessToken = loginResponse.authResponse?.accessToken
      if (!accessToken) {
        reject(new Error('Facebook login was cancelled or did not return access.'))
        return
      }

      facebook.api('/me/permissions', (permissionResponse) => {
        const friendPermission = permissionResponse.data?.find(
          (permission) => permission.permission === 'user_friends',
        )
        if (friendPermission?.status !== 'granted') {
          reject(new Error('Facebook has not granted friend-list access. Please allow the Friends permission in the Facebook prompt.'))
          return
        }
        resolve(accessToken)
      })
    }, {
      scope: 'email,user_friends',
      auth_type: 'rerequest',
      return_scopes: true,
    })
  }))
}

/**
 * Optional Facebook identity linking and privacy-preserving friend matching.
 * The short-lived provider token is used only for the authenticated sync request.
 */
export function FacebookConnection() {
  const { session } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [matches, setMatches] = useState<FacebookMatch[]>([])
  const [hasSynced, setHasSynced] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const facebookIdentity = session?.user.identities?.find(
    (identity) => identity.provider === 'facebook',
  )

  async function connectFacebook() {
    if (!session?.user) {
      toast('Please sign in to Spotlight first.')
      return
    }

    setBusy(true)
    const redirectTo = `${window.location.origin}${window.location.pathname}#/amigos`
    const { error } = await supabase.auth.linkIdentity({
      provider: 'facebook',
      options: {
        scopes: 'email user_friends',
        redirectTo,
      },
    })
    setBusy(false)

    if (error) toast(error.message)
  }

  async function findFriends() {
    setBusy(true)
    let providerToken: string
    try {
      providerToken = await requestFacebookFriendToken()
    } catch (error) {
      setBusy(false)
      toast(error instanceof Error ? error.message : 'Facebook could not provide friend access.')
      return
    }

    const { data, error } = await supabase.functions.invoke('facebook-friends', {
      body: { action: 'sync', providerToken },
    })
    setBusy(false)
    if (error || data?.error) {
      // Supabase invoke errors can hide the Edge Function's JSON response body.
      let detail = data?.error as string | undefined
      if (!detail && error && typeof error === 'object' && 'context' in error) {
        const context = (error as { context?: unknown }).context
        if (context instanceof Response) {
          try {
            const payload = await context.clone().json() as { error?: string }
            detail = payload?.error
          } catch {
            // Fall back to the SDK error message below.
          }
        }
      }
      toast(detail || errorMessage(error))
      return
    }

    setMatches((data?.matches ?? []) as FacebookMatch[])
    setHasSynced(true)
    await logEvent('facebook_friends_synced', {
      meta: { eligible_friends: data?.eligibleFriends ?? 0, matches: data?.matches?.length ?? 0 },
    })
    toast(data?.matches?.length
      ? `Found ${data.matches.length} Facebook friend${data.matches.length === 1 ? '' : 's'} on Spotlight`
      : 'No eligible Facebook friends on Spotlight yet')
  }

  async function addFriend(userId: string) {
    setBusyId(userId)
    const { error } = await supabase.rpc('send_amigo_request', { p_recipient: userId })
    setBusyId(null)
    if (error) {
      toast(errorMessage(error))
      return
    }
    setMatches((current) => current.filter((person) => person.id !== userId))
    await logEvent('facebook_friend_request_sent')
    toast('Amigo request sent')
  }

  async function disconnectFacebook() {
    if (!facebookIdentity || !window.confirm('Disconnect Facebook and remove your saved friend matches?')) return
    setBusy(true)
    const { error: cleanupError } = await supabase.functions.invoke('facebook-friends', {
      body: { action: 'disconnect' },
    })
    if (cleanupError) {
      setBusy(false)
      toast(errorMessage(cleanupError))
      return
    }
    const { error } = await supabase.auth.unlinkIdentity(facebookIdentity)
    setBusy(false)
    if (error) {
      toast(error.message)
      return
    }
    setMatches([])
    setHasSynced(false)
    toast('Facebook disconnected')
  }

  return (
    <section className="card facebook-connection">
      <p className="eyebrow">FACEBOOK</p>
      <h2 className="section-title">Find your Facebook friends</h2>
      {facebookIdentity ? (
        <>
          <p className="muted small">
            Facebook is connected. Spotlight only checks friends who also use this Facebook app and have allowed friend access.
          </p>
          <p className="small"><strong>Connected</strong></p>
          <button type="button" className="btn btn-primary btn-block" onClick={findFriends} disabled={busy}>
            {busy ? 'Opening Facebook…' : hasSynced ? 'Find Facebook friends again' : 'Find Facebook friends'}
          </button>
          {hasSynced && matches.length === 0 && (
            <p className="muted small">No eligible Facebook friends found on Spotlight yet. More may appear when friends join and connect Facebook.</p>
          )}
          {matches.length > 0 && (
            <div className="amigos-list">
              <p className="small"><strong>Friends you may know</strong></p>
              {matches.map((person) => (
                <div className="amigo-row" key={person.id}>
                  <Avatar name={person.display_name} avatarId={person.avatar_id} />
                  <div className="grow">
                    <strong>{person.display_name}</strong>
                    <p className="muted small">@{person.username}</p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-small" disabled={busyId === person.id} onClick={() => addFriend(person.id)}>
                    Add
                  </button>
                </div>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-text btn-small" onClick={disconnectFacebook} disabled={busy}>
            Disconnect Facebook
          </button>
        </>
      ) : (
        <>
          <p className="muted small">
            Connect Facebook to discover people you already know on Spotlight. Your existing Spotlight account stays the same.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={connectFacebook}
            disabled={busy || !session}
          >
            {busy ? 'Opening Facebook…' : 'Connect Facebook'}
          </button>
          <p className="muted small">
            Only friends who also use Spotlight through this Facebook app and grant access can be discovered.
          </p>
        </>
      )}
    </section>
  )
}
