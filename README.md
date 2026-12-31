# CampusDrive

## 1. Project overview
Name: CampusDrive | Student: YOUR NAME | Roll no: YOUR ROLL NO | Problem 3
Summary: Private, quota-limited file vault shared by ABES clubs and departments.

## 2. System parameters (`backend/config.js`)
Quota 15 MB, share links 10 minutes, 3 versions kept, PDF/PNG/JPG/DOCX only.

## 3. Technical architecture
```mermaid
flowchart LR
  U[Browser] --> F[Vercel: static UI]
  U -->|REST + JWT| B[Render: Node/Express]
  B --> D[(Supabase Postgres)]
  B --> S[(Supabase Storage, private bucket)]
```
| Layer | Service | Model and reason |
|---|---|---|
| Frontend | Vercel | PaaS: we deploy code, Vercel runs the hosting |
| Backend | Render | PaaS: we manage the app, not the OS |
| Database | Supabase Postgres | PaaS (managed database) |
| Storage | Supabase Storage | PaaS (managed object storage) |

CampusDrive itself is SaaS, on a public cloud. The backend is stateless.

## 4. Proof of zero cost
Vercel Hobby, Render Free, Supabase Free. No card entered and no paid plan started. (Confirm before submitting.)

## 5. Scaling to 800 users
The single free Render instance fails first: each upload or download is held in memory (up to 20 MB), so
simultaneous transfers can exhaust RAM, and bcrypt logins compete for CPU. Database connections are also
limited (the pool holds 10; requests queue). Uploads to one tenant are serialised by a row lock.
Fix: run several stateless instances behind a load balancer with autoscaling, and let browsers transfer
directly to storage with short-lived signed URLs. Storage is another limit: 800 users in many tenants could
exceed the free 1 GB (about 68 full tenants).

## 6. Setup and API
1. Supabase: run `backend/schema.sql` in the SQL editor; create a **private** Storage bucket named `files`.
2. `cd backend && cp .env.example .env`, fill it, then `npm install && npm start`.
3. `cd frontend && npx serve -l 5000`; set `FRONTEND_URL=http://localhost:5000`.

Variables: DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY, JWT_SECRET, FRONTEND_URL, ROLL_NO

| Endpoint | Purpose |
|---|---|
| GET /health | Roll number, problem, commit |
| POST /api/signup, /api/login | Returns a token |
| GET /api/me, /api/activity | Profile, activity log |
| POST /api/files | Upload (multipart field `file`) |
| GET /api/files | List files and versions |
| GET /api/files/{id}/download?version=n | Download |
| POST /api/files/{id}/restore `{version}` | Restore |
| DELETE /api/files/{id} | Delete (owner only) |
| POST /api/files/{id}/share | Create expiring link |
| GET /s/{token} | Public download; 410 after expiry |
| GET /api/tenants/{id}/usage | Used and remaining bytes |

All `/api` routes except signup and login need `Authorization: Bearer <token>`.

## 7. Important links
Live demo: | /health: | GitHub: | Video:

## 8. Declaration
This is my own work. AI tools used: Claude (generated the initial code and README); describe your changes.
