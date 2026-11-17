# Environment files

Which `.env` file each process reads, and the template to start it from. Every live env file is git-ignored; only the `*.example` templates are tracked.

| File | Read by | Start from |
|---|---|---|
| `backend/.env.local` | **Backend in development**: `cd backend && npm run dev` runs `dotenv -e .env.local -- tsx watch` | `cp backend/.env.example backend/.env.local` |
| `backend/.env` | Backend run outside dev (`npm start`) | `backend/.env.example` |
| `.env` / `.env.local` | Vite (`npm run dev`, `npm run build`), e.g. `VITE_BASE_PATH` | written by `npm run setup:env` |
| `.env` beside `docker-compose.yml` | The single app image (self-hosting, `install.sh`) | `.env.example` |
| `downloader.env` | The optional Drovie Downloader container in `docker-compose.yml` | `downloader.env.example` |
| `.env.prod` | Production; the deploy job writes it from GitHub secrets | `.env.prod.example` |

If a backend variable isn't picked up in development, you are almost certainly editing the wrong file: `backend/.env.local` is the one `tsx` loads.

Most integration keys (TMDB, OMDb, Jackett, Trakt and so on) are stored in the database and set in **Settings**. The env values only seed the first boot; a saved setting wins after that. The required ones are `JWT_SECRET` (generate with `openssl rand -base64 32`) and the database connection.

Set permissions to `600` after creating any of these files, and never paste secrets into issues or pull requests.

Until PLX-360 an `environments/` folder held a second set of templates and two helper scripts. They had drifted from `backend/.env.example` and nothing ran them, so they were removed.
