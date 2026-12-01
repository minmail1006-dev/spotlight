# Deploying Facebook friend discovery

This feature is developed on `feature/facebook-friend-discovery`. It is not live until its database migration and Edge Function are deployed and the code is merged/deployed.

## One-time Supabase setup

Run these commands in the Spotlight Codespace terminal. They do not expose your Supabase access token or Facebook App Secret in the repository.

```bash
supabase login
supabase link --project-ref talchwzgyseaoyrhkyad
```

Generate a private HMAC key and store it as a Supabase Edge Function secret (not in Vite environment variables and never in Git):

```bash
supabase secrets set FACEBOOK_ID_HASH_SECRET="$(openssl rand -hex 32)"
```

Deploy the function:

```bash
supabase functions deploy facebook-friends
```

The function also uses the standard Supabase Edge Function secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

## Database

The new migration is `supabase/migrations/009_facebook_friend_index.sql`. It creates a private table with RLS enabled and no client policies. Only the Edge Function's service-role client can read or write it.

After reviewing and approving the migration, apply pending migrations with:

```bash
supabase db push
```

Do not run this until you explicitly approve the database change.

## Meta

The Meta app must request `user_friends` and have the necessary access for the intended audience. Meta's Friends edge returns only friends who have also used Facebook Login with this same app and granted access. App Review / Advanced Access may be required outside app-role testing.

## Privacy and behaviour

- Facebook provider tokens are passed to the authenticated Edge Function for the request only; they are not saved to Spotlight tables.
- Raw Facebook IDs and names are not stored. IDs are HMAC-SHA256 hashed with the server-only secret.
- Only discoverable, non-test Spotlight profiles are suggested.
- Existing Amigos and pending requests are excluded.
- Facebook matches are suggestions only. The existing Amigo request/acceptance flow is still required.
- Disconnect deletes the user's saved hash index and unlinks the Facebook identity.
