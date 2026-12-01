import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function hashFacebookId(id: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id))
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const hashSecret = Deno.env.get('FACEBOOK_ID_HASH_SECRET')
    if (!supabaseUrl || !anonKey || !serviceKey || !hashSecret) {
      return json({ error: 'Facebook friend discovery is not configured yet.' }, 503)
    }

    const authorization = req.headers.get('Authorization')
    if (!authorization) return json({ error: 'Please sign in again.' }, 401)

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: authData, error: authError } = await userClient.auth.getUser()
    if (authError || !authData.user) return json({ error: 'Your Spotlight session has expired. Please sign in again.' }, 401)

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const body = await req.json().catch(() => ({})) as { action?: string; providerToken?: string }
    const userId = authData.user.id

    if (body.action === 'disconnect') {
      const { error } = await admin.from('facebook_friend_index').delete().eq('owner_id', userId)
      if (error) throw error
      return json({ matches: [], disconnected: true })
    }

    if (body.action !== 'sync' || typeof body.providerToken !== 'string' || !body.providerToken) {
      return json({ error: 'Reconnect Facebook to refresh your friend matches.' }, 400)
    }

    const { data: accountData, error: accountError } = await admin.auth.admin.getUserById(userId)
    if (accountError || !accountData.user) throw new Error('Could not verify the linked Facebook account.')
    const facebookIdentity = accountData.user.identities?.find((identity) => identity.provider === 'facebook')
    if (!facebookIdentity) return json({ error: 'Facebook is not linked to this Spotlight account.' }, 400)

    const meResponse = await fetch('https://graph.facebook.com/v27.0/me?fields=id', {
      headers: { Authorization: `Bearer ${body.providerToken}` },
    })
    const me = await meResponse.json()
    if (!meResponse.ok || typeof me.id !== 'string') {
      return json({ error: 'Facebook access expired or was revoked. Please reconnect Facebook.' }, 401)
    }
    // identity.id is Supabase's internal identity-row UUID, not the Facebook user ID.
    // Compare only the external provider ID (or its provider identity_data value).
    const identityData = facebookIdentity.identity_data as Record<string, unknown> | undefined
    const linkedFacebookId = facebookIdentity.identity_id ?? (typeof identityData?.id === 'string' ? identityData.id : undefined)
    if (!linkedFacebookId) {
      return json({ error: 'Spotlight could not verify the linked Facebook account. Please disconnect and reconnect Facebook.' }, 400)
    }
    if (me.id !== linkedFacebookId) {
      return json({ error: 'The Facebook account returned does not match the account linked to Spotlight. Please reconnect using the same Facebook account.' }, 403)
    }

    const friendIds = new Set<string>()
    let nextUrl: string | null = 'https://graph.facebook.com/v27.0/me/friends?fields=id&limit=500'
    let pages = 0
    while (nextUrl && pages < 5) {
      const pageResponse = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${body.providerToken}` },
      })
      const page = await pageResponse.json()
      if (!pageResponse.ok) {
        const message = page?.error?.message
        return json({ error: message || 'Facebook could not provide your eligible friend list.' }, 400)
      }
      for (const friend of page.data ?? []) {
        if (typeof friend.id === 'string' && friend.id !== me.id) friendIds.add(friend.id)
      }
      const candidate = page.paging?.next
      nextUrl = typeof candidate === 'string' && new URL(candidate).origin === 'https://graph.facebook.com'
        ? candidate
        : null
      pages += 1
    }

    const ownHash = await hashFacebookId(me.id, hashSecret)
    const friendRows = await Promise.all(
      Array.from(friendIds, async (id) => ({
        owner_id: userId,
        facebook_id_hash: await hashFacebookId(id, hashSecret),
        record_type: 'friend' as const,
        updated_at: new Date().toISOString(),
      })),
    )
    const rows = [
      { owner_id: userId, facebook_id_hash: ownHash, record_type: 'self' as const, updated_at: new Date().toISOString() },
      ...friendRows,
    ]

    const { error: clearError } = await admin.from('facebook_friend_index').delete().eq('owner_id', userId)
    if (clearError) throw clearError
    const { error: insertError } = await admin.from('facebook_friend_index').insert(rows)
    if (insertError) throw insertError

    const friendHashes = friendRows.map((row) => row.facebook_id_hash)
    if (friendHashes.length === 0) return json({ matches: [], eligibleFriends: 0 })

    const { data: matchingIds, error: matchError } = await admin
      .from('facebook_friend_index')
      .select('owner_id')
      .eq('record_type', 'self')
      .in('facebook_id_hash', friendHashes)
      .neq('owner_id', userId)
    if (matchError) throw matchError

    const ids = [...new Set((matchingIds ?? []).map((row) => row.owner_id))]
    if (ids.length === 0) return json({ matches: [], eligibleFriends: friendIds.size })

    const { data: profiles, error: profileError } = await admin
      .from('profiles')
      .select('id, display_name, username, avatar_id')
      .in('id', ids)
      .eq('discoverable', true)
      .eq('is_test_account', false)
    if (profileError) throw profileError

    const { data: connections, error: connectionsError } = await admin
      .from('amigos')
      .select('user_low, user_high')
      .or(`user_low.eq.${userId},user_high.eq.${userId}`)
    if (connectionsError) throw connectionsError

    const { data: pendingRequests, error: requestsError } = await admin
      .from('amigo_requests')
      .select('sender_id, recipient_id')
      .eq('status', 'pending')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    if (requestsError) throw requestsError

    const alreadyConnected = new Set((connections ?? []).map((row) =>
      row.user_low === userId ? row.user_high : row.user_low,
    ))
    const requestCounterparts = new Set((pendingRequests ?? []).map((row) =>
      row.sender_id === userId ? row.recipient_id : row.sender_id,
    ))
    const availableProfiles = (profiles ?? []).filter((profile) =>
      !alreadyConnected.has(profile.id) && !requestCounterparts.has(profile.id),
    )

    return json({
      matches: availableProfiles,
      eligibleFriends: friendIds.size,
    })
  } catch (error) {
    console.error('facebook-friends error:', error)
    return json({ error: 'Could not refresh Facebook friends. Please try again.' }, 500)
  }
})
