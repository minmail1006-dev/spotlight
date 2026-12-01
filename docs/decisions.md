# Decision log

The course requires that the build can be explained and justified. Each line: decision, reason.

| # | Decision | Why |
|---|----------|-----|
| 1 | Mobile-first web app (not a native app) | Easiest to demo and test: testers open a link on their own phone, no install. |
| 2 | React + TypeScript + Vite | Widely used, fast to build, type checking catches mistakes early. |
| 3 | Supabase (Postgres + Auth + Realtime) as backend | Real multi-user data so testers on different phones see each other's plans; free tier; no server to run. |
| 4 | GitHub Pages hosting via GitHub Actions | Free, deploys automatically on every push. Hash-based URLs (`#/plan/...`) because Pages has no server-side routing. |
| 5 | Business rules in the database (RPC functions + RLS), not only in the UI | A user cannot cheat by calling the API directly (e.g. check in without the code). |
| 6 | Check-in verified with a 4-character venue code | Simplest realistic verification: staff show the code or it is on a table card. QR would need a camera flow. Simulated in the test (the facilitator gives the code). |
| 7 | "Together" = 2+ distinct users checked in on the same plan, from 30 min before to 2 h after start | Matches the platform's purpose (real meetups) and filters out solo discount hunters. |
| 8 | Discount set per venue (seed 15–20 %, default 20 %) | Addresses loop B2 (margin pressure): venues choose what they can afford. |
| 9 | Max one discount per user per venue per day | Limits discount hunting and protects venue margins. |
| 10 | Host picks group size 2–8, max 3 upcoming plans per host | Keeps plans small and safe; limits "thin plans" (loop B1). |
| 11 | "Join instead?" suggestion when posting a plan at the same venue ±90 min | Directly targets B1 dilution: fewer, fuller plans. |
| 12 | Discount ticket shows a live clock and a code | Staff can see it is live and not an old screenshot. |
| 13 | Email + password login, email confirmation turned off; 6 shared test accounts with quick login | Fast for user tests. Must be stated in the report as a simplification. |
| 14 | 18+ checkbox enforced by a database trigger | Basic safety requirement; cannot be skipped from the UI. |
| 15 | Report button on every plan; reports visible to admin | Governance for loop B3 (safety). |
| 16 | Plans only at listed public venues; no free-text addresses | Safety: meetups always happen in public places. |
| 17 | Only first name shown to other users; email hidden | Data minimisation (GDPR). |
| 18 | Event log + admin page with funnel, median times and CSV export | The course requires testing and reporting what was observed. |
| 19 | Reset button (admin only) re-creates 10 sample plans relative to now | Every test session starts from the same state. |
| 20 | All venues and seed users are fictional and labelled as such | No real business has agreed to the offers. |
| 21 | The word "lonely" is never used in the interface | Stigma is one of the root causes; the app frames it as spontaneous fun. |
| 22 | Map with MapLibre GL JS + OpenFreeMap tiles (OpenStreetMap data) | Free and open source, no account or API key, always up to date, and shows Copenhagen's buildings in 3D. Mapbox/Google need accounts and (for Google) billing. |
| 23 | Map shows pins with discount and number of open plans; tapping a pin shows the venue's next plans | Makes "where is something happening near me?" visible, which supports the activity loop (R1). |
| 24 | Neighbourhood chips fly the map to an area; "Show on map" from each venue page | Lets users find places in a specific part of the city, as requested. |
| 25 | Venue coordinates are plausible spots in the right neighbourhood | The venues are fictional; real coordinates would come from partner venues. |
| 26 | The map code is loaded only when the map is opened | The map library is large; the rest of the app stays fast on mobile data. |

| 27 | Facebook is an optional linked identity, not a replacement login | Users keep their existing Spotlight account; discovery is limited to Facebook friends who also use the app and grant access. |
| 28 | Facebook friend matching uses app-scoped IDs transformed with a server-only HMAC key | The database stores only keyed hashes, never raw Facebook IDs or provider access tokens; the Edge Function checks the token belongs to the signed-in linked identity. |
| 29 | Facebook friend matches are suggestions, not automatic friendships | A person must still send and accept the existing Amigo request; only profiles marked discoverable are shown. |
