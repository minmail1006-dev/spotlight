import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { logEvent } from '../lib/log'
import { useToast } from './ui'
import { supabase } from '../lib/supabase'

/**
 * Links Facebook to the currently signed-in Spotlight account.
 * This deliberately does not sign the user out or create a second account.
 */
export function FacebookConnection() {
  const { session } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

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
        scopes: 'email,user_friends',
        redirectTo,
      },
    })
    setBusy(false)

    if (error) {
      toast(error.message)
      return
    }

    await logEvent('facebook_connect_started')
  }

  return (
    <section className="card facebook-connection">
      <p className="eyebrow">FACEBOOK</p>
      <h2 className="section-title">Find your Facebook friends</h2>
      {facebookIdentity ? (
        <>
          <p className="muted small">
            Facebook is connected to your Spotlight account. Friend discovery will appear here when Meta grants the required access.
          </p>
          <p className="small"><strong>Connected</strong></p>
        </>
      ) : (
        <>
          <p className="muted small">
            Connect Facebook to help discover people you already know on Spotlight. Your existing Spotlight account stays the same.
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
