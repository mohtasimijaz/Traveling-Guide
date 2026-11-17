# Travelling Guide

A free navigation and discovery app for people new to **Karachi** or **Islamabad & Rawalpindi**:
food, stays, sights and everyday essentials near you, with prices in rupees, opening hours, photos,
one-tap directions through Google Maps, and a **day planner** that fits a whole day out into a
budget (transport included). Android and iOS from one codebase, plus an admin website.

Islamabad and Rawalpindi are one region: "near you" lists places from both cities by distance, and
each place is labelled with its city (from its address, local area names, then the official
Islamabad Capital Territory boundary; unclear border places go to an admin "Check city" list).

Everything runs on free services with no credit card: OpenStreetMap data, OpenFreeMap map tiles,
Photon search, Supabase (database, login, photo storage) and the Google Maps app for navigation.

```
app/       Mobile app (React Native + Expo SDK 58, TypeScript)
backend/   Supabase database schema, places import script (Karachi, Islamabad & Rawalpindi), database tests
admin/     Admin website (React + Vite): dashboard, user activity, review queue, places, events
```

---

## 1. Run the app on your phone (5 minutes, no accounts needed)

The app works straight away on live OpenStreetMap data.

1. Install **Expo Go** on your phone (Play Store / App Store).
2. On your computer:
   ```bash
   cd app
   npm install
   npx expo start
   ```
3. Scan the QR code with Expo Go (Android) or the Camera app (iPhone). Phone and computer must be on the same Wi-Fi.

To try it in a web browser instead: `app\start-web.cmd`, then open http://localhost:8081.

Without the database (step 2) the app still finds places, filters by budget and distance, shows
opening hours and navigates. Login, reviews, price reports, photos, events and activity tracking
switch on once the database is connected.

> **Important:** the free public OpenStreetMap servers (Overpass) are often slow (10–40 s) and
> limit each phone to a couple of requests at a time. They are only the fallback. For a fast app,
> do step 2: places then load from your own database in about 20 ms.

---

## 2. Set up the free database (Supabase, ~20 minutes)

1. Create a free account at https://supabase.com and a **New project** (region: choose the closest,
   e.g. Mumbai or Singapore). Save the database password somewhere safe.
2. In the project, open **SQL Editor → New query**, paste the whole of
   `backend/supabase/migrations/20261027000000_init.sql`, and click **Run**.
3. Do the same with `backend/supabase/migrations/20261027000100_storage.sql` (photo storage)
   and then `backend/supabase/migrations/20261028000000_multicity.sql` (cities, planner prices)
   and `backend/supabase/migrations/20261029000000_search_by_city.sql` (search by city and area,
   which also lets Karachi Guide 1.0 phones find Islamabad & Rawalpindi places without updating)
   and ackend/supabase/migrations/20261102000000_cities.sql (the list of cities, so new cities
   need no app update). Each file is safe to run again.
4. **Authentication → Providers → Email**: make sure Email is enabled. Under **Email Templates →
   Magic Link**, include `{{ .Token }}` in the message so users receive a 6-digit code.
5. **Project Settings → API**: copy the **Project URL**, the **anon public** key and the
   **service_role** key.

### Connect the app and admin website

Copy each `.env.example` to `.env` and fill it in:

| File | Values |
|---|---|
| `app/.env` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` |
| `admin/.env` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| `backend/.env` | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (**never** put this one in the app) |

### Load the cities into the database

```bash
cd backend
npm install
npm run import:karachi               # ~16,000 Karachi places
npm run import:twin                  # ~3,600 Islamabad & Rawalpindi places
```

### Add a new city (no app update needed)

```bash
npm run import -- --add-city "Lahore" --dry-run   # optional preview, writes places-lahore.json
npm run import -- --add-city "Lahore"             # adds the city and imports its places
```

The script finds the city on the map (with its Urdu name), adds it to the `regions`/`cities` tables,
imports its places and builds its area list from the busiest neighbourhoods. Every installed app
(1.2 and later) picks the city up the next time it opens. Refresh a listed city later with
`npm run import -- --city lahore`.

How the app handles location: it always uses the phone's real GPS position, in any city. In a city
that isn't in the database yet, "near you" shows live OpenStreetMap places around the user with a
"we're still adding this city" note, so the app is useful everywhere from day one.

Re-run it every month or two to pick up new places. It never overwrites prices confirmed by users
or edited by an admin, cities picked by an admin, ratings, or uploaded photos. The twin-city import
also looks up famous places by name (Faisal Mosque, Saidpur Village, Jinnah Super, Kohsar Market…)
so a gap in the bulk download never hides a landmark. If a public OpenStreetMap server is busy, the
script retries and switches mirror automatically; just run it again if it gives up.

### Make yourself an admin

1. Sign in once in the app (Profile → Sign in) with your email.
2. In the Supabase SQL editor run:
   ```sql
   update profiles set is_admin = true
   where id = (select id from auth.users where email = 'you@example.com');
   ```

---

### Optional: Google places for better coverage

Where OpenStreetMap is thin, the app can also ask Google (through a server function that keeps the
key secret and enforces a daily limit). Step-by-step setup: [GOOGLE_SETUP.md](GOOGLE_SETUP.md).

## 3. Admin website

```bash
cd admin
npm install
npm run dev     # http://localhost:5174
```

Sign in with your admin email. You get:

- **Dashboard**: active devices, signed-in users, searches, navigations, top searches, most viewed places, daily activity.
- **User activity**: every tracked action (searched, viewed, navigated, called, saved, reported…) with time, person or device, and area. Filter by person/device; export to CSV.
- **Review queue**: approve/reject price reports, photos ("Main photo" sets the place's cover), new places, and problem reports ("Hide place" for closed ones).
- **Places**: search any place, filter by city; set a confirmed price (locks it against user reports), add "Good to know" tips, hide it. "Check city (border places)" lists places near the Islamabad–Rawalpindi border to confirm in one click; your choice is kept in future imports.
- **Planner prices**: petrol price per litre, rickshaw / ride-app / bike-ride fares, bus ticket and parking. Update the petrol price when it changes (1st and 16th of the month); the app uses it from the next plan.
- **Events**: add food festivals, concerts and melas; publish when ready.

To put it online for free: `npm run build` and drag the `admin/dist` folder onto https://app.netlify.com/drop.

---

## 4. How prices work

| Badge | Meaning |
|---|---|
| Green "confirmed" | Set by an admin, or 3+ users reported amounts within 35% of each other (range = middle 50% of those reports, rounded to Rs 50) |
| Amber "estimated" | Calculated automatically from chain, place type, cuisine, name and area |
| Dashed "not reported yet" | No data; invites the user to report |

Food is per person (Under Rs 1,000 / 1,000–2,500 / 2,500–5,000 / 5,000+). Stays are per night
(Under Rs 6,000 / 6,000–15,000 / 15,000–30,000 / 30,000+). Each user can report a place's price
once per day, so one person can't confirm a price alone.

## 5. Day planner

People (1 to 20), a **total** budget for the whole group, start/finish time, start point, interests
and how they get around: ride app, rickshaw, bike ride, walk + bus, or their **own car or bike** (fuel
= road distance ÷ km per litre × the admin's petrol price, plus parking). Rickshaws carry 3, cars 4,
bikes 2 (rider + 1), bike taxis 1; bigger groups are priced for more vehicles, with a warning.

The plan keeps 10% aside as a safety margin. When the budget is short it first picks cheaper
places, then leaves out paid tickets, the snack and breakfast, and keeps lunch, dinner and free
sights longest, and says what a full day would need ("Plan with Rs X", "Cheaper transport",
"Shorter day"). Each stop has Swap and Navigate; plans can be saved on the phone and shared on
WhatsApp.

## 6. Activity tracking and privacy

On first launch users see what is recorded and choose **Agree** or **Continue without sharing**
(they can change it later in Profile). With consent the app records searches, places viewed,
navigations, calls, saves, filters and contributions, plus the approximate area (rounded to
~100 m) at that moment, with a random device ID, and the account if signed in. Events queue on the
phone, survive restarts and upload in batches. Only admins can read them (enforced by the database).

Google Play and the App Store require a privacy policy that matches this; the app includes one
(Profile → Privacy policy). Host the same text on a web page for the store listings.

---

## 7. Building for the stores

```bash
cd app
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview   # installable APK (free tier)
```

- **Android:** share the APK directly for free, or publish on Google Play (one-time USD 25).
- **iOS:** test free with Expo Go; publishing needs an Apple Developer account (USD 99/year).

---

## 8. Tests

| Command | What it covers |
|---|---|
| `cd app && npm test` | 371 tests: prices, opening hours, distances, OSM mapping, search, filters, regions and city labels (official boundary, sector names, border cases), fares, day planner (budget fitting, swaps, sharing), map security, tracking, network retries/hedging, data service fallbacks, sign-in, tab bar, components, screens |
| `cd app && npm run test:stress` | 11 speed tests (20,000 places, 10,000 tracking events, planner on 6,000 places and 100 random groups); run when the computer isn't busy |
| `cd backend && npm test` | 72 tests: the real schema in an in-memory Postgres, security rules for every table, price confirmation, ratings, import, cities and admin-locked cities, planner prices, admin dashboard, stress (25,000 places) |
| `cd admin && npm test` | 76 tests: dashboard, place editor (map pin, city, opening hours, validation, photo upload), planner prices page, CSV export safety, events |
| `cd app && npm run typecheck && npm run lint` | TypeScript and lint |

## 9. Known limitations

- **Free OpenStreetMap servers are slow or rate-limited at busy times.** The database import fixes
  this for normal use; without it, the first load in a new area can take up to a minute.
- **OpenStreetMap coverage:** about 16,000 Karachi and 3,600 Islamabad & Rawalpindi places, but only
  ~3–6% have opening hours and ~5–10% have phone numbers. Outer areas (Surjani, Orangi, Landhi) and
  the Rawalpindi side are thinner. Users and admins can add missing places and correct details.
- **Day planner prices are estimates** from price bands and the admin's fares; the 10% margin covers
  normal differences. Places without listed hours use typical hours for their type.
- **Photos:** only famous landmarks have free Wikimedia photos at first. Others show an illustration
  until users or admins upload photos.
- **Travel times** are estimates (walking ~4.5 km/h, driving ~20 km/h average in city traffic).
  Live traffic and turn-by-turn directions come from Google Maps when the user taps Navigate.
- **Urdu** text is fully translated; the screen layout stays left-to-right.
