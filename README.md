# IndoorNav

IndoorNav helps visitors find their way around a building. Visitors can scan a QR sign to open a map and get directions. Admins can edit floor plans and print QR signs.

## Install

Install Git and Node.js 22.12 or newer with npm. Open a terminal and run:

```sh
git clone https://github.com/rasaljaman/indoornav.git
cd indoornav
npm ci
```

## Connect to the shared project

Ask the project maintainer for the shared Supabase project URL and its public anon key. If you need to edit maps, ask for an admin account too.

Create a file named `.env` next to `package.json` by copying [.env.example](.env.example). In PowerShell, run `Copy-Item .env.example .env`. On macOS or Linux, run `cp .env.example .env`.

Open `.env` and replace the two placeholders with the values you received:

```dotenv
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

The `.env` file holds settings for your local copy. Vite reads it when it starts, so restart the dev server after editing it. Git ignores this file. Values prefixed with `VITE_` are visible in the browser. Use only the public client key here.

If you print QR signs for visitors, set `VITE_PUBLIC_APP_URL` to the deployed site's URL so the signs open on their phones. For local development you can leave it unset.

## Run locally

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000) in your browser. Edits appear as you save. Press Ctrl+C in the terminal to stop the server.

## Build and preview

```sh
npm run build
npm run preview
```

The build creates the production site in `dist/` using the environment values present at build time. The preview command serves that build locally. Open the URL it prints in the terminal.
