# Lanceringstjekliste

**Udgiv ikke som færdig produktion, før alle nedenstående manuelle tests er bestået.**
Kør helst først i et separat testprojekt og på et testrepository. To
adskilte TaskFlow/GitHub-konti A (ejer) og B (medlem) er minimum.

## Automatiske tests

- [x] Edge Function: OAuth-identitet, state/PKCE, afvisning af genbrugt state, krypteret token på tværs af funktionskald, CORS og workspace-grænser.
- [x] Repoimport, offentligt repo kræver bekræftelse, issue-oprettelse og sync (mock).
- [x] Fjernede kodeeditor-endpoints vender 404, ingen fil-write-kald.
- [x] Frontend: HTML ID'er, links og ruter, workspace-scope, deadlineberegning.
- [x] Pages-fallback bevarer ruter og afviser ekstern viderestilling.
- [x] Frontend: udlogget forside og dashboard med workspace (simuleret DOM).
- [x] Frontend: kommentarer/underopgaver og recipient-specifik notifikation (mock).

Kør: npm test (12 beståede tests) og npm run build (bestået med eksempelværdier).
Ikke verificeret: live SQL-migration, Supabase RLS, faktisk GitHub OAuth på dit domæne,
Edge Function deployment, GitHub Actions deployment og faktisk browserlayout. Testene er simulations- og statiske tests, ikke en
ekstern penetrationstest eller produktionsgodkendelse.

## Konti og offentlig side

- [ ] Udlogget: / viser forside, /login og /register virker, /privacy åbner.
- [ ] Registrér ny GitHub-konto B; OAuth går tilbage til det rigtige domæne.
- [ ] Eksisterende login A fungerer; session overlever refresh.
- [ ] Log ud: ingen private data vises; andet brugerlogin læser ikke A's data.
- [ ] Profilnavn og avatar fra GitHub opdateres korrekt.
- [ ] App-forbindelse kræver samme GitHub-identitet; afbryd knappen virker.
- [ ] Eksport indeholder egne tilgængelige registreringer, ikke andres.
- [ ] Kontaktmail er aktiv, og data-/privatlivsoplysninger afspejler den
      faktiske drift og de data, der indsamles.
- [ ] Den ansvarlige for tjenesten kan hjælpe brugere med kontosletning.

## Workspaces, roller og RLS

- [ ] Opret to workspaces, A1 og A2, med separate projekter og opgaver.
- [ ] A inviterer B til A1; B ser badge og kan acceptere/afvise.
- [ ] B har ingen adgang til A2, heller ikke ved direkte URL eller
      direkte Supabase-/backend-forespørgsel som B.
- [ ] B kan ikke oprette projekter eller administrere repo-koblingen
      uden administratorrolle. B kan arbejde med opgaver i A1.
- [ ] A promoverer B til admin og derefter medlem igen.
- [ ] B kan ikke ændre ejerens rolle eller promote sig selv.
- [ ] Ved fjernelse/frivillig udmelding mister B adgangen, og tildelinger
      til B frigives. Også gamle notifikationer og aktivitet er utilgængelige.
- [ ] Scope-valg, faner, kalender, aktivitet og søg bevarer workspace ved refresh.
- [ ] Forsøg at læse kommentarer, underopgaver, notifikationer eller
      aktivitet fra et workspace, som B ikke er medlem af: skal afvises.
- [ ] Forsøg at ændre forfatter, task_id eller recipient_id direkte via API:
      skal afvises af kolonneprivilegier/RLS.
- [ ] Test både ejere, admin, medlem, udlogget og fjernet medlem.

## Opgaver og teams

- [ ] Opret projekt med deadline; kalender viser deadline og projektlink.
- [ ] Opret task, ændr titel, beskrivelse, prioritet og deadline.
- [ ] Drag and drop og status-select virker og bevares efter reload.
- [ ] Lav underopgave, markér færdig, slet og kontrollér efter reload.
- [ ] A og B kan skrive kommentarer. Kun forfatteren kan slette sin kommentar.
- [ ] Tildel opgave til B. B ser notifikation og kan markere den læst.
- [ ] A skriver kommentar på B's opgave; B ser ny notifikation.
- [ ] Aktivitet viser kun eksisterende opgaver i tilladte workspaces.
- [ ] Tekst med < > & vises som tekst, ikke HTML.
- [ ] Invalide data og mistet forbindelse vises som en tydelig fejl.

## GitHub

- [ ] Appen er installeret med begrænsede permissions på et testrepository.
- [ ] A kan oprette privat testrepo / importere eksisterende.
- [ ] Offentligt repo kræver eksplicit bekræftelse.
- [ ] B uden GitHub-adgang kan ikke læse repoets private commits og issues.
- [ ] A kan se repo-overblik og åbne GitHub-links.
- [ ] Opret et nyt issue fra en opgave og link et eksisterende.
- [ ] Luk issue på GitHub; tryk synkroniser i TaskFlow; status bliver Færdig.
- [ ] Fjern repo-kobling: repo eksisterer stadig i GitHub.
- [ ] GitHub App-forbindelse virker på tværs af Edge Function-kald; ved udløbet
      token kan den forbindes igen uden at gamle repo-koblinger forsvinder.
- [ ] Almindelig brugers token har ingen adgang til tf_edge_* tabeller/RPC.
- [ ] Forkert Origin afvises og uautoriseret API request giver 401.
- [ ] Genbrugt eller udløbet OAuth-state afvises.
- [ ] GitHub API afviser filredigering via de tidligere TaskFlow-endpoints.

## Visuel og teknisk kvalitet

- [ ] Test i Chrome/Edge på 1920x1080 og laptopstørrelse.
- [ ] Test mobil på ca. 390 px: forside, sidepanel, opgaver og kalender.
- [ ] Navigér med tastatur og test fokusorden, labels og fejladvarsler.
- [ ] Ingen JavaScript-fejl i Console på normalt login og ruter.
- [ ] Alle CSS/JS assets returnerer korrekt MIME-type. Manglende asset er 404.
- [ ] HTTPS virker og API'et afviser normale forespørgsler uden login.
- [ ] Pages-refresh på app-ruter bevarer workspace og virker uden server.
- [ ] GitHub-repository indeholder ingen credentials.
- [ ] DB/portfolio/VPS-backup er verificeret og gendannelsesplan testet.
- [ ] Alle afhængigheder er gennemgået, og VPS kan opsiges uden at miste andre tjenester.
- [ ] Brug feedback fra testbrugere til at rette problemer før lancering.
