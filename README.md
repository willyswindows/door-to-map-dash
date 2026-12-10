# D2D Willy's Windows

Here's your full Lovable prompt, structured and ready to go:

Lovable Prompt: Door-to-Door Sales Field App

Project Overview: Build a mobile-first field sales web app for door-to-door sales teams. It should function similarly to SalesRabbit. The app should work in a mobile browser and desktop browser. The priority is mobile usability.

Tech Stack & Integrations

Frontend: React (mobile-first responsive design)

Backend/Auth/Database: Supabase (authentication, real-time database, row-level security)

Maps: Google Maps JavaScript API with Places API

Hosting: Vercel or Netlify

Authentication & User Roles

Users can sign up and log in via email/password using Supabase Auth

Two roles:

Admin/Manager – can view all team members' activity, manage users, assign areas

Rep – can only manage their own pins and activity

When a new user signs up, they are assigned the Rep role by default. Admins can promote users.

Core Features

1. Interactive Map (Google Maps)

On login, the map loads centered on the user's current GPS location

Users can drop pins anywhere on the map by tapping/clicking

Each pin has a type, selected at the time of dropping:

🟡 Flyer Delivered

🟢 Knocked (someone answered)

🔵 Quote Given

🟠 Comeback (scheduled follow-up)

🔴 Not Interested

⭐ Sale / Closed

Each pin type should have a distinct color/icon on the map

Tapping an existing pin opens a detail card showing all logged info

Pins from all team members are visible on the map (with rep name shown)

Admins can filter the map by rep, date range, or pin type

2. Pin Detail / Interaction Logger

When a rep drops a pin or taps an existing one, a bottom sheet or modal opens with:

Lead Name (text field)

Address (auto-filled from map location using Google Places reverse geocoding)

Pin Type (dropdown or button selector)

Notes (free text)

Follow-up Date/Time (for Comeback pins)

Rep Name (auto-filled from logged-in user)

Timestamp (auto-filled)

Save / Cancel buttons

3. Team Management (Admin Only)

Admin dashboard page listing all reps

Ability to invite reps by email

Ability to view any rep's activity log

Ability to deactivate a rep account

4. Activity Feed / Log

A list view (accessible from bottom nav) showing all recent interactions

Each entry shows: pin type icon, lead name, address, rep name, timestamp

Filterable by rep, pin type, and date

Admins see all reps' activity; reps only see their own

5. Comeback / Follow-Up Reminders

Comeback pins with a follow-up date/time should trigger an in-app notification or banner reminder when the rep logs in near that time

List of upcoming comebacks accessible from the nav

Database Schema (Supabase)

users table (extends Supabase auth.users):

id, email, full_name, role (admin | rep), created_at, is_active

pins table:

id, user_id (FK), lead_name, address, latitude, longitude, pin_type, notes, follow_up_datetime, created_at, updated_at

UI / UX Requirements

Mobile-first design — large tap targets, bottom sheet modals, bottom navigation bar

Bottom nav tabs: Map, Activity, Comebacks, Profile

Admins get an additional Team tab

Clean, minimal design — dark map with bright pin colors works well

Loading states and error handling throughout

Works offline for viewing cached pins (nice to have, not required for V1)

Out of Scope for V1

Native iOS/Android app (web app only for now)

Payment processing

Route optimization

CRM integrations

Notes for Lovable

Use Supabase for all backend logic — auth, database, and row-level security policies so reps can only write their own data but read all team pins

Use Google Maps JavaScript API — you will need to accept a Google Maps API key as an environment variable (VITE_GOOGLE_MAPS_API_KEY)

Keep the UI component library consistent — shadcn/ui is preferred

Prioritize the map and pin dropping flow first, as that is the core loop

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://door-to-map-dash.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/1496be60-1b38-4cf4-982c-de19142eb048).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
