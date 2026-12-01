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

/**
 * Optional Facebook identity linking and privacy-preserving friend matching.
 * The provider token is sent only to the authenticated Edge Function and is
 * never written to the database or browser logs.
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
        scopes: 'user_friends',
        redirectTo,
      },
    })
    setBusy(false)

    if (error) toast(error.message)
  }

  async function reconnectFacebook() {
    if (!facebookIdentity) {
      await connectFacebook()
      return
    }

    setBusy(true)
    const { error: unlinkError } = await supabase.auth.unlinkIdentity(facebookIdentity)
    if (unlinkError) {
      setBusy(false)
      toast(unlinkError.message)
      return
    }

    try {
      window.sessionStorage.removeItem('spotlight-facebook-provider-token')
    } catch {
      // Ignore unavailable browser storage.
    }

    const redirectTo = `${window.location.origin}${window.location.pathname}#/amigos`
    const { error } = await supabase.auth.linkIdentity({
      provider: 'facebook',
      options: { scopes: 'user_friends', redirectTo },
    })
    setBusy(false)
    if (error) toast(error.message)
  }

  async function findFriends() {
    setBusy(true)
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
    const providerToken = sessionData.session?.provider_token
      ?? window.sessionStorage.getItem('spotlight-facebook-provider-token')
    if (sessionError || !providerToken) {
      setBusy(false)
      toast('Facebook access needs refreshing. Please reconnect Facebook.')
      return
    }

    const { data, error } = await supabase.functions.invoke('facebook-friends', {
      body: { action: 'sync', providerToken },
    })
    setBusy(false)
    if (error || data?.error) {
      toast(data?.error || errorMessage(error))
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
            {busy ? 'Looking for friends…' : hasSynced ? 'Refresh Facebook friends' : 'Find Facebook friends'}
          </button>
          <button type="button" className="btn btn-text btn-small" onClick={reconnectFacebook} disabled={busy}>
            Refresh Facebook access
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
