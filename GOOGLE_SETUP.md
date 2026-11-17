# Turning on Google places

The app asks Google only where our own data is thin (fewer than 8 places within 1 km of the user)
or when a name search finds fewer than 5 matches. Google's key stays on the Supabase server; the app
never contains it. A daily limit (set in the admin website) stops Google calls for the rest of the day
once it's reached, and the app then uses only our own data.

Do these steps yourself: they involve your Google account and card. **Never paste the Google key
into a chat, an email or the app's code.**

## 1. Google Cloud: project, billing and key

1. Open <https://console.cloud.google.com> with your Gmail account and create a project
   (top bar > project picker > **New project**, name it "Travelling Guide").
2. **Billing** (left menu) > **Link a billing account** > add your card. Google uses it only past the
   free monthly allowance, and the limits below keep you under it.
3. **APIs & Services > Library**: search **Places API (New)** > **Enable**.
4. **APIs & Services > Credentials > Create credentials > API key**. Then **Edit API key**:
   - **API restrictions > Restrict key** > tick only **Places API (New)** > Save.
   - Leave **Application restrictions** on "None": the key is used from Supabase's servers, not from phones.
5. **Hard daily caps** (a second safety net next to the app's own): **APIs & Services > Places API (New)
   > Quotas & system limits**. Find the per-day limits for **Search Nearby** and **Search Text** requests,
   edit each and set **150**.
6. **Budget alert**: **Billing > Budgets & alerts > Create budget**, amount USD 1, alerts at 50% and 100%
   to your email. You'll know straight away if anything ever starts costing money.

## 2. Supabase: database, server function and key

1. **SQL Editor > New query**: paste all of `backend/supabase/migrations/20261103000000_google_places.sql`
   and **Run** (adds the daily counter and the on/off setting; safe to run again).
2. **Edge Functions > Deploy a new function > Via editor**:
   - Function name: `google-places`
   - Replace the sample code with all of `backend/supabase/functions/google-places/index.ts`
   - Leave **Verify JWT** on (only the app can call it) > **Deploy**.
3. **Edge Functions > Secrets > Add new secret**:
   - Name: `GOOGLE_MAPS_API_KEY`
   - Value: the key from step 1.4 > **Save**.

## 3. Admin website

**Settings > Google places**: check **Use Google places** is ticked and the daily limit is 150
(raise it later if you need to). "Used today" shows how many lookups have been made.

## 4. Tell Claude

Say it's done. Claude then checks the server function answers, and publishes the app update
(over the air, no reinstall) so phones start using Google where our data is thin.

## What it costs

| Google request | Free each month (approx.) | Used for |
|---|---|---|
| Search Nearby (Pro fields) | ~5,000 | Filling thin "near you" lists |
| Search Text (Pro fields) | ~5,000 | Name searches with few matches |

The app asks only for the cheaper "Pro" fields (name, position, type, address), not ratings, photos or
opening hours. With a daily limit of 150 the app stays inside the free allowance. Check Google's current
prices on the Google Maps Platform pricing page before raising the limit a lot.
