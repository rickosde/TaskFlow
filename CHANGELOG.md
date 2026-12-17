# Changelog

## 2.0.1 – GitHub Pages

- VPS-backend erstattet af Supabase Edge Function med krypterede GitHub-tokens.
- Engangs OAuth-state, databasebaserede rate limits og leases.
- Automatisk Vite-build og Pages-deployment via GitHub Actions.
- Custom domain, HTTPS-guide og direkte SPA-ruter via 404-fallback.
- Eksisterende workspace-, task- og GitHub-data beholdes.
- 12 automatiske tests og lokalt Vite-build bestået; live setup skal testes.

## 2.0.0 – release candidate

- Ny offentlig hjemmeside, separat login/registrering og data-/privatlivsside.
- Original mørk, grønblå TaskFlow-identitet og forbedret responsiv struktur.
- Repositories og GitHub samlet i én navigation. Base og workspace scopes.
- Monaco, filnavigation, kodeeditor, commit-/branch-/PR-skrivning fjernet
  både i UI, kodeafhængigheder og backend-ruter.
- Projektdeadlines, kalender, status-select på opgavekort, fremdrift.
- Underopgaver, kommentarer, aktivitetslog, medlemsroller og notifikationer.
- Dataeksport, bedre tomme visninger og eksplicitte adgangs-/fejlbeskeder.
- Ny additiv Supabase-migration med RLS, kolonneprivilegier og triggerlogik.
- CI, deployment- og testguide til rickodevelopment.dk.

## 1.6.0

- GitHub App, fælles workspace-repository, issues og API.
- Indbygget kodeeditor (afløst i 2.0).
