# TaskFlow

Projektstyring for udviklere. TaskFlow er ikke en kodeeditor: det forbinder
projekter, opgaver og teams med GitHub.

**Version 2.0.1 – GitHub Pages release candidate**. Den er klar til at blive installeret
og funktionstestet; offentlig produktionsklarhed kræver tests mod den
rigtige Supabase-database og GitHub App.

## Funktioner

- Offentlig forside, GitHub-login, eksisterende email-login og profil.
- Separate workspaces, medlemsroller og invitationer inde i appen.
- Projekter med deadlines; Kanban-opgaver, tildeling, prioritet, kalender,
  underopgaver og kommentarer.
- Aktivitetshistorik og ulæste notifikationer ved tildeling og kommentarer.
- GitHub App: repository-oprettelse/import, commits, branches, issues,
  pull requests, milestones og releases (læsevisning).
- Opret eller tilknyt GitHub Issues fra opgaver; manuel synkronisering af
  lukkede issues. Fælles repository-kobling pr. workspace.
- Eksport af egne tilgængelige registreringer.

## Teknologi

HTML, CSS og JavaScript med Vite; Supabase Auth/PostgreSQL med RLS og en
Supabase Edge Function til GitHub App. GitHub Pages hoster frontend; ingen VPS. Ingen Monaco eller React.

## Kør lokalt

Brug Node.js 22.12+ eller helst 24 LTS. Kopiér `.env.example` til `.env`,
og indsæt din Supabase URL og **publishable** key. Brug ikke service_role.

```sh
npm ci
npm test
npm run dev
npm run build
```

Brug den eksisterende TaskFlow 1.6-database; kør `taskflow-2.0.sql` efter
den tidligere `github-app.sql`. GitHub App-funktionerne kræver den
deployede Edge Function github-api og migrationen taskflow-pages.sql. Se DEPLOY.md.

- [Installation og flytning til hoveddomænet](DEPLOY.md)
- [Funktionstest før offentlig lancering](QA.md)
- [Versionshistorik](CHANGELOG.md)

## Sikkerhed og begrænsninger

- GitHub App-tokens krypteres server-side og gemmes i Supabase i op til otte timer.
  Hvert opslag kræver brugerens egen GitHub-adgang og workspace-adgang.
- Workspaces deler repository-koblinger, ikke automatisk GitHub-adgang.
- Invitationer og opgavenotifikationer vises i appen. Der sendes ikke
  automatiske e-mails. Notifikationer opdateres ca. hvert 20. sekund, mens
  appen er synlig, eller ved manuel opdatering.
- Issue-synkroniseringen er manuel, envejs fra lukkede issues til færdige
  opgaver. Den behandler højst 1.000 koblinger og 500 lukkede GitHub-issues
  pr. kald. Repositoryer med flere issues kan kræve udvidelse af løsningen.
- Aktivitetshistorik registreres fra installation af den nye migration;
  tidligere aktivitet opfindes ikke. Historik knyttes til eksisterende
  opgaver, så slettede opgaver fjerner deres underliggende historik.
- Dataeksport omfatter egne tilgængelige workspaces, projekter, opgaver,
  kommentarer, underopgaver og profil, ikke en fuld databasebackup.
- Ingen selvbetjent kontosletning i denne udgave. Kontaktoplysninger
  fremgår af data- og privatlivssiden; kontrollér at de er aktuelle.
- Ingen licens til offentlig genbrug er tildelt her; ejeren bestemmer
  selv, om og hvordan koden skal licenseres.

Kør QA-tjeklisten med mindst to separate GitHub/Supabase-konti inden
produktet erklæres produktionsklart.
