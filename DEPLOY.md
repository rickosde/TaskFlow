# TaskFlow 2.0.1 – GitHub Pages + Supabase (uden VPS)

Målet er https://rickodevelopment.dk. GitHub Pages hoster Vite-buildet,
og Supabase håndterer Auth, database og GitHub API. Der er intet Caddy,
systemd, SSH eller Node.js-serverkrav i drift. Node bruges kun til build.

## 1. Forberedelse

- Behold din nuværende TaskFlow og VPS, indtil den nye er testet.
- Gem DB-backup, gamle DNS-indstillinger og den gamle hjemmesides kode.
- Pak denne ZIP ud i en NY mappe. **Kopiér ikke gamle backendfiler.**
- Kopiér den gamle frontend-.env til den nye mappe, eller brug .env.example.
  Den skal kun indeholde VITE_SUPABASE_URL og VITE_SUPABASE_PUBLISHABLE_KEY.
- Brug Node 24 (eller en kompatibel Node 22-version).
- Kør i PowerShell fra projektmappen:

```powershell
npm ci
npm test
npm run build
npm run dev
```

Her ses TaskFlow lokalt. Live GitHub App-forbindelsen konfigureres
i næste trin. Slå ikke GitHub App's Client Secret ind i nogen VITE-variable.

## 2. Supabase SQL

Brug samme Supabase-projekt: pxhiwktidzczufuqzwlx.
I SQL Editor: kør følgende i rækkefølge:

1. github-app.sql hvis du ikke allerede har kørt den fra version 1.6.
2. taskflow-2.0.sql hvis du endnu ikke har installeret 2.0-migrationen.
3. **taskflow-pages.sql** (NY). Den er nødvendig for Edge Function.

Dette forudsætter eksisterende fungerende TaskFlow 1.6-database med
de gamle workspace.sql og github.sql. Ingen gamle brugertabeller
eller registreringer slettes. De fire nye tf_edge_* tabeller er kun
tilgængelige for serverrollen; almindelige brugere og udloggede må
ikke kunne læse eller skrive i dem.

## 3. Supabase Edge Function

I den nye projektmappe, brug PowerShell:

```powershell
npx supabase login
Copy-Item supabase/functions/.env.example supabase/functions/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
notepad supabase/functions/.env
```

Udfyld den nye, lokale og Git-ignorerede fil:

| Variabel | Værdi |
| --- | --- |
| APP_ORIGIN | https://rickodevelopment.dk |
| TF_PUBLISHABLE_KEY | Din eksisterende Supabase publishable key |
| GITHUB_APP_SLUG | taskflow-devtools |
| GITHUB_CLIENT_ID | Client ID for GitHub App (ikke OAuth login-appen) |
| GITHUB_CLIENT_SECRET | Client Secret for den samme GitHub App |
| TF_TOKEN_KEY | Base64-nøglen på 32 bytes fra node-kommandoen |
| TF_ALLOW_LOCAL_DEV | false |

Gem nøglen privat. Den gamle klienthemmelighed kan genbruges fra din VPS
uden at dele den her eller lægge den i Git. Alternativt opret en ny
Client Secret på GitHub; behold den gamle, indtil migrationen virker.

Function bruger Supabase's indbyggede SUPABASE_SERVICE_ROLE_KEY.
Hvis dit projekt ikke længere tilbyder den legacy-nøgle, kan du sætte
TF_DATABASE_SECRET til en server-only Supabase secret key (sb_secret_...).
Brug ALDRIG disse nøgler i frontend, GitHub Pages eller VITE_ variabler.

Deploy:

```powershell
npx supabase secrets set --project-ref pxhiwktidzczufuqzwlx --env-file supabase/functions/.env
npx supabase functions deploy github-api --project-ref pxhiwktidzczufuqzwlx --use-api
```

CLI bruger server-side bundling, så Docker behøves ikke.
Konfigurationen har verify_jwt=false, fordi GitHub callback modtager
eksterne redirect-kald. Funktionen selv validerer alle normale API-kald
med Supabase Auth. Callback kræver engangs-state og PKCE; CORS tillader
kun hoveddomænet (og valgfri lokal udvikling).

Kontrollér i Supabase > Edge Functions, at github-api findes.
Uden login skal følgende give 401:

```powershell
curl.exe -i "https://pxhiwktidzczufuqzwlx.supabase.co/functions/v1/github-api?action=status"
```

Hvis svaret er 503, er function secrets ikke komplette. Hvis 500 eller
en databasefejl opstår under login, kontrollér function logs og SQL.
En 401 uden login beviser kun, at den anonyme forespørgsel afvises.

## 4. GitHub App + Supabase Auth

På GitHub > Settings > Developer settings > GitHub Apps > TaskFlow DevTools:

- Homepage URL: https://rickodevelopment.dk
- Tilføj NØJAGTIGT denne Redirect URI:
  https://pxhiwktidzczufuqzwlx.supabase.co/functions/v1/github-api/callback
- Behold gammel VPS-redirect midlertidigt.
- Token expiration: Enabled. Webhook: Inaktiv, da sync er manuel.
- Contents, Metadata, Pull requests: Read-only.
- Issues: Read and write.
- Repository creation: Read and write hvis tilgængelig; alternativt
  importér eksisterende repositories. GitHub kan afvise oprettelse
  afhængigt af appens permissions og installation.
- Installér appen kun på repositories du vil give den adgang til.

Den særskilte OAuth-app til Supabase GitHub-login ændres ikke til
Edge Function-callback. Den skal stadig bruge:

https://pxhiwktidzczufuqzwlx.supabase.co/auth/v1/callback

I Supabase > Authentication > URL Configuration:

- Site URL: https://rickodevelopment.dk
- Redirect URLs: tilføj https://rickodevelopment.dk/
- Behold tidligere URL under overgangen; tilføj http://localhost:5173/
  til lokal udvikling hvis nødvendigt.

Hvis du bruger TF_ALLOW_LOCAL_DEV=true under test, er GitHub App callback
stadig til hoveddomænet. Brug produktion til hele OAuth-testen.

## 5. GitHub repository og automatisk Pages-deployment

Opret et nyt tomt repository (fx TaskFlow), ikke din gamle portfolio.
Privat repository kan bruges hvis din GitHub-plan tillader Pages der;
ellers offentligt efter kontrol for hemmeligheder.

I det nye repository: Settings > Secrets and variables > Actions >
Variables > New repository variable. Tilføj:

- VITE_SUPABASE_URL = https://pxhiwktidzczufuqzwlx.supabase.co
- VITE_SUPABASE_PUBLISHABLE_KEY = din sb_publishable_... key

Det er offentlige frontend-værdier. GitHub Client Secret,
TF_TOKEN_KEY, Supabase server secret og .env-filer må IKKE uploades.

Settings > Pages > Source: GitHub Actions. Workflow ligger allerede
i .github/workflows/pages.yml. Den bygger frontend på main-push
og udgiver dist (ikke kildekoden, SQL eller Supabase-filerne).

Fra den nye lokale mappe:

```powershell
git init -b main
git add .
git status --short
git diff --cached --stat
```

Kontrollér at der IKKE er .env, supabase/functions/.env, private nøgler,
node_modules eller dist i listen. Læs også git diff --cached før commit.

```powershell
git commit -m "TaskFlow 2.0.1 - GitHub Pages"
git remote add origin https://github.com/rickosde/TaskFlow.git
git push -u origin main
```

Brug repositoryets faktiske clone-URL. Følg Actions > Deploy TaskFlow
to GitHub Pages. Hvis første deploy kører før Pages er slået til,
kør workflow igen efter at have valgt GitHub Actions som source.

## 6. Flyt rickodevelopment.dk fra den gamle Pages-side

Buildet er beregnet til hoveddomænet (root /), ikke den midlertidige
projekt-URL rickosde.github.io/TaskFlow/. Derfor test hoveddomænet.

1. Gem backup af den gamle portfolio. Kontrollér helst domæneverifikation
   i din GitHub-kontos Settings > Pages (følg GitHubs TXT-instruktion).
2. Fjern custom domain rickodevelopment.dk fra den gamle GitHub Pages-side.
   Sæt straks custom domain **rickodevelopment.dk** i den nye repos
   Settings > Pages. Gem. Den gamle kode skal ikke slettes.
   CNAME-filen er inkluderet som dokumentation, men Actions kræver
   også at domænet er indstillet i Pages.
3. I one.com DNS: hvis domænet allerede peger på GitHub Pages, behold
   disse records. Ellers sæt de fire A-records for roden (@):

   - 185.199.108.153
   - 185.199.109.153
   - 185.199.110.153
   - 185.199.111.153

   Valgfri IPv6 AAAA: 2606:50c0:8000::153, 2606:50c0:8001::153,
   2606:50c0:8002::153, 2606:50c0:8003::153.
   www CNAME: rickosde.github.io.
   Fjern kun konkurrerende A/AAAA/ALIAS/ANAME for roden og forkert
   www-record. Behold MX, TXT, SPF, DKIM og andre uafhængige records.
4. Afvent DNS og vælg Enforce HTTPS. Åbn https://rickodevelopment.dk/.
5. Test direkte links /login, /workspace, /github osv. GitHub Pages
   har ingen dynamisk routing; 404.html sender kendte app-ruter til
   root, som gendanner stien, søgningen og URL-fragmentet før appstart.
   En kort redirect ved refresh er forventet.

## 7. Test før du opsiger VPS

- Log ind med din eksisterende konto (du skal logge ind på ny på
  dette domæne). Bekræft at eksisterende projekter stadig er der.
- Under GitHub: forbind den nye GitHub App igen. Test import, repo,
  commits og issue-link/sync med et testrepo. Tokens fra VPS'ens
  hukommelse kan ikke flyttes.
- Test med en anden bruger: invitation, workspace-scope og afvisning
  af private data. Kontrollér QA.md.
- Prøv refresh af /task/<id>, login/logout og mobil.
- GitHub Pages er frontend; Supabase kan have kvoter eller pause et
  inaktivt projekt på gratisplan. Kontrollér dit projekts forbrug.
- Hvis VPS'en har andre ting (Discord-bots, e-mails, andre sites),
  flyt dem eller tag beslutning om dem separat.
- Når alt virker, fjern gamle taskflow-subdomæne A/AAAA-records hvis
  de peger på VPS'en; fjern også gamle GitHub App og Supabase redirects.
  Alternativt kan one.com konfigurere en viderestilling, hvis den
  funktion understøtter dit DNS-setup. GitHub Pages kan ikke selv
  viderestille et ekstra vilkårligt subdomæne til denne side.
- Tag backup af nødvendige VPS-filer og secrets; først derefter kan
  du opsige VPS'en hos din hostingudbyder.

## Fremtidige opdateringer

Frontend:

```powershell
git add .
git commit -m "Update TaskFlow"
git push
```

GitHub Actions tester, bygger og deployer. Hvis du ændrer Edge Function,
deploy den separat med supabase functions deploy-kommandoen ovenfor.
Databasemigrationer køres bevidst separat, ikke automatisk ved push.

API-tokens er krypterede med AES-GCM og binder bruger-ID og GitHub-ID.
Forbindelsen udløber efter højst otte timer; ingen refresh tokens
gemmes. Udløbne rækker ryddes ved nye App-forbindelser. Ved ændring
af TF_TOKEN_KEY skal alle forbinde igen. Der er engangs-OAuth-state,
servervalidering, databasebaserede rate limits og leases for ændringer.
Logud og Afbryd fjerner lokalt token; fuld tilbagekaldelse kan også
gøres i GitHub-indstillingerne.

## Rollback

Behold gammel VPS, kode og DNS-backup indtil migrationen er godkendt.
Hvis nødvendigt, gendan gammel Pages-custom domain og de oprindelige
DNS-indstillinger; behold DB-migrationer og undgå at overskrive nye data.
Den gamle TaskFlow kan fortsat køre på subdomænet indtil det fjernes.

Officielle vejledninger:
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https
- https://supabase.com/docs/guides/functions/deploy
- https://supabase.com/docs/guides/functions/secrets
