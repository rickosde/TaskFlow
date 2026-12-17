TaskFlow 2.0.1 - GitHub Pages + Supabase

Læs DEPLOY.md først.
1. Kør taskflow-pages.sql i samme Supabase-projekt (efter tidligere migrationer).
2. Konfigurér og deploy Edge Function github-api efter guiden.
3. Opsæt GitHub App callback og Supabase Auth URL.
4. Upload projektet til et GitHub repository og vælg Pages / GitHub Actions.
5. Flyt rickodevelopment.dk til det nye repository og test alt.
6. Opsig først VPS, når det virker og andre tjenester er håndteret.

Der er ingen Node-server eller Caddy i denne pakke. Node bruges til at bygge frontend.
12 automatiske tests og Vite-build bestod. Live database, GitHub OAuth og deployment
skal stadig testes på dine konti.
