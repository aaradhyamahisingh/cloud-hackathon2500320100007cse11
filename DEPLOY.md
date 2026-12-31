1. Supabase: new project, run schema.sql, create private bucket `files`.
2. Push to a public GitHub repo from your own account.
3. Render: New Web Service, root `backend`, build `npm install`, start `npm start`, add the .env variables.
   DATABASE_URL: use the **Session pooler** string (the direct one is IPv6 only).
4. Put the Render URL in frontend/config.js. Vercel: import repo, root `frontend`, preset "Other".
5. Set FRONTEND_URL on Render to the Vercel URL (no trailing slash).
Test: two clubs cannot open each other's file IDs (404); 16 MB upload is rejected; a 4th version drops the 1st;
a share link returns 410 after 10 minutes; a renamed .exe is rejected.
Demo video: signup, invite, upload, versions, restore, share + expiry, quota rejection, isolation, /health.
