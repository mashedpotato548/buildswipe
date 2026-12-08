# Journal

Pour reprendre après une interruption : lire `CLAUDE.md`, puis la dernière entrée ci-dessous.

## Session 1 — 6 décembre 2026

### État

- **Étape 0 : faite.** Projet, Git, `CLAUDE.md`, `docs/DECISIONS.md`, `docs/COMPTES.md`, `docs/PLUS_TARD.md`, `.env.example`.
- **Étape 1 : construite et testée, en attente de la validation du fondateur.** Ne pas commencer l'étape 2 avant son accord sur le rendu et la fluidité.

### Ce qui existe

- `/deck` : deck du Validator avec 5 cartes d'exemple. Swipe droite (fusionner), gauche (refuser, motif obligatoire), haut (demander des changements), bouton « Later », annulation 5 s, clavier (flèches, `L`, `Z`), boutons équivalents, fusion refusée avec explication, écran « All caught up », mode sombre automatique, animations réduites respectées.
- Lecteur QA : un onglet par critère (échecs d'abord), lecture au toucher, étapes horodatées cliquables, précédent / suivant, plein écran. 10 vraies vidéos d'exemple.
- `/design` : tous les jetons et composants, clair et sombre côte à côte.
- PWA : manifeste et icônes (installable). Pas encore de notifications.
- Une route d'exemple `POST /api/demo/decisions` qui valide la forme d'une décision et ne fait rien d'autre.

### Vérifié

- Typage strict, lint : sans erreur.
- 76 tests unitaires (jetons et contrastes AA, calcul du swipe, règles de fusion, mémoire du deck, garde-fou jetons Claude).
- Tests de bout en bout sur la version de production, format téléphone tactile et ordinateur : voir le dernier résultat dans le message de fin de session.
- Captures d'écran regardées : deck clair et sombre, petit téléphone (360 × 640), carte en cours de glissement, panneau de refus, lecteur QA, page `/design`.

### Non vérifié

- **Aucun essai sur un vrai téléphone.** La fluidité à 60 images par seconde sur un Android de milieu de gamme n'est pas mesurée : seul le fondateur peut le constater. Les tests prouvent que seuls `transform` et `opacity` changent pendant le geste, pas la cadence réelle.
- **Pas de déploiement.** Il faut le compte Vercel du fondateur (`docs/COMPTES.md`, section 1).
- Vibration, plein écran et installation sur iPhone : non testables ici.
- Prix et régions de Vercel, Neon, Clerk, E2B, Resend : connus par résumés de recherche seulement.

### En attente du fondateur

1. Créer le compte Vercel et importer le dépôt (5 minutes).
2. Essayer `/deck` et `/design` sur son téléphone ; valider ou demander des retouches.
3. Répondre aux questions : rôles dans notre base plutôt que l'option payante de Clerk ; confirmation écrite d'Anthropic sur le modèle « abonnement » ; organisation GitHub pour la GitHub App et le dépôt de démonstration ; nom du produit.

### Prochaine étape (après validation)

Étape 2 : comptes, espaces, rôles, invitations, notifications push. Commencer par relire les documentations de Clerk et de Neon (sites à autoriser dans le réseau de la session, sinon elles ne sont pas lisibles).

### Pièges rencontrés

- Le site de shadcn/ui, ceux de Vercel, Neon, Clerk, E2B, Resend, Next.js et Tailwind sont bloqués par le réseau de la session. Les documentations de Next.js et de Base UI sont lisibles dans `node_modules`.
- Next.js 16.5 : `middleware` s'appelle `proxy`, les composants dépendant du navigateur passent par `use(browser())` dans un `<Suspense>`.
- Dans les tests, une carte qui s'envole reste une fraction de seconde dans la page (désactivée) : cibler la carte du dessus avec `:not([inert])`.

## Session 2 — 7 décembre 2026

### État

- **Étape 1 : validée par le fondateur** (« oui tout me va, continue »). Produit renommé **BuildSwipe**.
- **Étape 2 : construite et testée ici ; pas encore essayée avec les vrais comptes.** Elle ne sera vraiment terminée que lorsque le fondateur aura branché Neon, Clerk et les clés de notification (`docs/COMPTES.md`, sections 2 à 6) et essayé sur son téléphone. Ne pas commencer l'étape 3 avant.

### Ce qui existe en plus

- Connexion (Clerk, pour l'identité seulement), création d'un espace de travail, invitations par e-mail, trois rôles, changement de rôle, retrait d'un membre, règle « toujours au moins un Admin ».
- Pages : `/` (porte d'entrée), `/welcome` (créer un espace, accepter une invitation), `/w/<espace>/deck`, `/requests` (vide pour l'instant), `/team`, `/settings` (notifications), `/sample` (deck d'exemple, public), `/setup` (liste de ce qui reste à brancher + fabrique des clés de notification).
- Notifications push : service worker, écran d'activation (Android : un bouton puis la demande ; iPhone : étapes « Share → Add to Home Screen »), bouton d'essai, interrupteurs push / e-mail, heures calmes, badge du nombre de cartes en attente.
- Côté serveur : base (8 tables, migrations appliquées à chaque déploiement), isolation entre entreprises, enveloppe unique des routes, limites de fréquence, journal d'audit.

### Vérifié

- `npm run check` : typage, lint, 149 tests unitaires, 140 tests de bout en bout (téléphone + ordinateur), sur la version de production avec une vraie base Postgres en mémoire.
- Tests d'isolation : un membre de l'entreprise A ne peut ni lire ni modifier les membres, invitations ou réglages de B (services et routes).
- Test qui échoue si une route ou un champ accepte une valeur ressemblant à un jeton Claude.
- Captures d'écran de tous les nouveaux écrans regardées, clair et sombre, téléphone et ordinateur.
- **Site en ligne après l'envoi** (`https://buildswipe.vercel.app`, 7 décembre, 21 h 10 UTC) : `/` annonce « Sign-in is not set up yet » ; `/sample`, `/design`, `/setup` (trois lignes « Missing »), `/sw.js`, le manifeste répondent ; `/deck` renvoie vers `/sample` ; une création d'espace sans connexion est refusée (503), une valeur en forme de jeton Claude est refusée (422), une requête venant d'un autre site est refusée (403) ; la fonction répond depuis Francfort.
- Avec de fausses clés Clerk : la construction réussit, les pages protégées renvoient vers Clerk, `/sample` et `/setup` restent ouvertes, les routes répondent 401.

### Non vérifié

- **Inscription et connexion réelles par Clerk**, e-mail d'invitation envoyé par Clerk, comportement de Clerk « Development » dans l'application installée sur l'écran d'accueil (iPhone surtout).
- **Réception d'une vraie notification sur un vrai téléphone** (Android et iPhone).
- Connexion à Neon et migrations pendant un déploiement Vercel.
- Les libellés exacts des boutons de Neon, Clerk et Vercel dans `docs/COMPTES.md` (lus dans leurs documentations, pas cliqués).

### En attente du fondateur

1. Rendre le dépôt privé (section 2 de `COMPTES.md`).
2. Neon (section 3), puis Clerk (section 4), puis clés de notification (section 5), puis redéployer (section 6). Une étape à la fois, avec confirmation.
3. Essayer : créer un compte, créer un espace, inviter une deuxième adresse, activer les notifications sur son téléphone, envoyer la notification d'essai.

### Prochaine étape (après validation)

Étape 3 : GitHub App, connexion d'un dépôt, modèle de workflow, déclenchement de l'agent. Relire d'abord la documentation de `anthropics/claude-code-action` et celle des GitHub Apps ; remplir la section 4 de `DECISIONS.md`.

### Pièges rencontrés

- La session ne lit pas les sites de Vercel, Neon, Clerk. Contournement : lancer une session fille sur l'environnement de travail « buildswipe » (réseau élargi), qui lit et rapporte. Pour la prochaine session, choisir directement cet environnement.
- Changer la visibilité du dépôt est interdit à la session : le fondateur le fait par clics.
- Cache Components : sans `await io()` avant un accès à la base, Next.js tente la requête pendant le pré-rendu et journalise une erreur (`Date.now()`).
- `import webpush from "web-push"` donne `undefined` : utiliser `import * as webpush`.
- Chromium sans écran répond « denied » aux demandes de notification : les tests simulent la permission et l'abonnement.
- Fuseau `Africa/Casablanca` : décalage variable selon la version des données de fuseaux ; les tests utilisent `Europe/Paris`.
- Les variables d'environnement exportées dans une commande ne survivent pas à la suivante : les passer sur la même ligne.

## Session 3 — 7 décembre 2026 (étape 3)

### État

- Le fondateur a décidé de faire **toutes ses tâches manuelles à la fin** (voir `DECISIONS.md` §1 bis). Les étapes s'enchaînent donc sans attendre ; la liste de ses tâches est dans `COMPTES.md`, section « Vos tâches, dans l'ordre ».
- **Étape 3 : construite et testée ici contre un faux GitHub. Rien n'a encore tourné sur le vrai GitHub.**

### Ce qui existe

- **Créer la GitHub App en un clic** depuis `/setup` (bouton « Create the GitHub App »), plus la fabrication de `APP_SECRET` et des clés de notification (« Generate keys »).
- **Connexion d'un dépôt** (`/w/<espace>/repos`, Admin seulement) : « Connect GitHub » → GitHub confirme quels dépôts l'Admin administre → il choisit → liste de contrôle du dépôt, relue chez GitHub toutes les 5 secondes : App installée, fichiers de workflow (bouton « Propose setup » qui ouvre une pull request, à fusionner par un humain), secret Claude, aperçu (étape 4), branche protégée (conseil).
- **« Connect Claude »** (`/w/<espace>/claude`, Admin et Requester) : guide en 5 pas, un seul champ (le **nom** du secret), bouton « Run a test » vert ou rouge avec la raison.
- **Webhooks GitHub** (`/api/webhooks/github`) : signature vérifiée, une seule application par livraison ; App désinstallée ou dépôt retiré → dépôt déconnecté.
- Modèles des deux fichiers de workflow, version 1 : seul le mode « test » existe ; les modes « build » et « QA » arrivent aux étapes 5 et 6.
- **Application de démonstration** dans `demo-repo/` : « Atlas Trading », suivi de commandes (connexion par e-mail factice, 40 commandes d'exemple, filtres, fiche commande, clients, base PostgreSQL, tests).
- Base : 4 nouvelles tables (`repos`, `github_repo_grants`, `claude_links`, `webhook_deliveries`) et le réglage `credential_mode`.

### Vérifié ici

- `npm run check` vert : typage, lint, 198 tests unitaires, 180 tests de bout en bout (téléphone + ordinateur ; 4 ignorés comme avant).
- Tests de bout en bout sur la version de production, téléphone et ordinateur, avec un faux GitHub qui refuse les appels faits avec trop peu de permissions : parcours complet de connexion, pull request de mise en place puis fusion, test Claude vert, rouge « secret absent », rouge « jeton refusé », rouge « fichiers absents » ; refus sur GitHub ; App installée nulle part ; adresse de retour falsifiée ; dépôt déjà pris par un autre espace ; désinstallation.
- Isolation : une autre entreprise reçoit « introuvable » sur chaque route et chaque page d'un dépôt qui n'est pas le sien. Rôles : seul l'Admin connecte et configure ; un Validator n'a pas de lien Claude.
- Jeton Claude : refusé dans le champ « nom du secret », sur chaque nouvelle route, dans l'adresse de retour de GitHub ; un jeton écrit dans une pull request et reçu par webhook n'atteint aucune table.
- Création de la GitHub App essayée sur une copie de l'application sans aucun réglage (comme au premier jour).
- Captures d'écran des nouveaux écrans regardées (clair, sombre, téléphone, ordinateur).
- Application de démonstration : construite, lancée avec une base, tests passés, captures regardées (par un agent auxiliaire, captures relues par moi).

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. La page de création de l'App chez GitHub accepte notre description telle quelle (noms des permissions, adresses).
2. Le retour après installation ramène bien l'Admin sur notre écran avec un code (option « demander l'autorisation à l'installation »).
3. **La lecture du secret par son nom** dans le workflow (`secrets[inputs.claude_secret]`) : non écrite dans la documentation GitHub. Repli noté dans `PLUS_TARD.md`.
4. Une vraie exécution de `anthropics/claude-code-action` avec un vrai jeton d'abonnement, et les noms exacts des étapes que GitHub renvoie (nous reconnaissons l'échec par le nom de l'étape).
5. La réception des vrais webhooks par l'application en ligne.
6. La CI de l'application de démonstration (`demo-repo/.github/workflows/ci.yml`, jamais exécutée).

### Prochaine étape

Étape 4 : configuration de l'aperçu (formulaire, valeurs de test chiffrées) et sandbox E2B avec « Test preview » sur l'application de démonstration. Relire d'abord la documentation d'E2B par une session fille (elle n'est pas lisible d'ici).

### Pièges rencontrés

- La session ne peut pas créer de dépôt GitHub : l'application de démonstration vit dans `demo-repo/`, exclue du typage, du lint et des tests de l'application principale.
- `/setup` était figée à la construction : elle lit maintenant ses réglages à chaque visite (`await connection()`).
- Dans les tests, `toHaveAttribute` passe sur un contenu déjà reçu mais pas encore affiché : pour une capture d'écran, attendre `toBeVisible`.
- Une page qui lit `process.env` ailleurs que dans `src/server/env.ts` est une erreur de convention : tout passe par ce fichier (`githubUrls()` pour les adresses de GitHub).

## Session 4 — 8 décembre 2026 (étape 4)

### État

- **Étape 3, version en ligne contrôlée** (8 décembre, 09 h 32 UTC, par une session auxiliaire, sur `https://buildswipe.vercel.app`) : `/setup` répond avec ses lignes « Missing » et ses deux boutons ; « Generate keys » affiche quatre lignes dont `APP_URL=https://buildswipe.vercel.app` ; le formulaire de création de la GitHub App pointe vers `github.com/settings/apps/new` ; le webhook répond « non configuré » (503) tant que les clés manquent ; un code en forme de jeton Claude est refusé (422) ; `/sample` et `/` fonctionnent ; les fonctions tournent à Francfort (`fra1`).
- **Étape 4 : construite et testée ici, sandbox comprise, mais avec une sandbox de remplacement locale. Rien n'a tourné sur le vrai E2B ni sur le vrai GitHub.**

### Ce qui existe

- **Écran « Preview »** d'un dépôt (`/w/<espace>/repos/<dépôt>/preview`, Admin seulement), ouvert depuis la liste de contrôle par « Set up preview » :
  - avertissement permanent « Use test values only. Never production secrets or production data. » ;
  - **« Analyse the repository »** : lance l'agent de configuration dans GitHub Actions du client (secret Claude de l'Admin, lecture seule) ; sa proposition arrive dans le formulaire ; en cas d'échec, une phrase dit pourquoi (secret absent, pas de réponse, réponse illisible…) ;
  - **formulaire de revue** : environnement, dossier, commandes, port, services, variables ; chaque **valeur de test** se saisit dans un champ masqué, est chiffrée et n'est plus jamais affichée ; on peut aussi tout écrire à la main ;
  - dépôt **non adapté** : dit clairement, avec la raison de l'agent et « Preview it anyway » ;
  - **« Test preview »** : huit étapes suivies en direct (toutes les 5 secondes) avec leurs journaux, verdict « Healthy » ou « Failed », **« Open preview »**, **« Ask the agent to fix »** (renvoie les journaux masqués à l'agent), « Stop ».
- **Page d'ouverture d'un aperçu** (`/w/<espace>/previews/<id>`) : vérifie que la personne est membre, affiche « Waking up preview… » si la sandbox dormait, puis envoie vers l'aperçu par un lien valable 60 secondes.
- **La « porte »** devant chaque aperçu, les limites (3 sandboxes par entreprise, plafonds par heure), le chiffrement des valeurs de test, le masquage des journaux : décisions 51 à 65.
- **Fichiers de workflow version 2** : nouvelle tâche `preview-config`. Les dépôts déjà branchés voient « à mettre à jour » et reçoivent la version 2 par pull request.
- **Gabarit de sandbox** `e2b/template.mjs` (Node 20/22/24, Python, PHP, PostgreSQL, Redis, Git).
- Base : 5 nouvelles tables (`workflow_jobs`, `preview_configs`, `preview_values`, `previews`, `preview_logs`). Sept nouvelles routes.

### Vérifié ici

- `npm run check` vert : typage, lint, 274 tests unitaires, 190 tests de bout en bout (téléphone + ordinateur ; 4 ignorés comme avant).
- **L'application de démonstration démarre de bout en bout dans la sandbox de remplacement** (`npm run test:sandbox`) : récupération du code, vrai PostgreSQL, installation, migrations, données d'exemple, construction, démarrage, puis réponse « Atlas » à travers la porte.
- Dans un vrai navigateur, téléphone et ordinateur : analyse → proposition → saisie d'une valeur de test → test → « Healthy » → ouverture à travers la porte ; échec au démarrage → journaux → « Ask the agent to fix » → nouvelle proposition ; agent en échec ; dépôt non adapté et configuration à la main.
- Sécurité : sans lien signé la porte répond « refusé » ; un lien déjà utilisé ou un cookie falsifié est refusé ; une autre entreprise reçoit « introuvable » sur chaque route et chaque page d'aperçu ; seul l'Admin lit et change la configuration (un Validator peut seulement ouvrir l'aperçu de test, un Requester rien) ; une valeur de test n'apparaît dans aucune réponse ni aucun journal ; un jeton en forme de clé Claude est refusé partout (y compris dans la réponse de l'agent) ; un jeton de tâche ne sert qu'à sa tâche, une seule fois, pendant 30 minutes ; la 4ᵉ sandbox d'une entreprise est refusée.
- Captures d'écran des huit états de l'écran regardées (téléphone et ordinateur).
- La commande du gabarit qui télécharge Node et vérifie son empreinte a été exécutée ici (Node 22.23.5).

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. **Tout E2B** : création, pause, réveil, destruction d'une sandbox ; construction du gabarit ; que la règle de pare-feu qui ferme le port de l'application est permise dans une sandbox (sinon l'aperçu échoue proprement et il faut le repli de `PLUS_TARD.md`) ; forme de l'adresse publique ; limites et prix de l'offre gratuite.
2. **Une vraie exécution de la tâche `preview-config`** : l'écriture de `--json-schema` dans `claude_args`, le refus des outils, le masquage du jeton de tâche dans les journaux GitHub, la lecture de la consigne par l'agent.
3. La qualité de la proposition de l'agent sur le dépôt de démonstration (ici, la réponse de l'agent est jouée par les tests).
4. Les points 1 à 6 de la session 3 restent ouverts.

### Prochaine étape

Étape 5 : la demande (écran du Requester, fiche rédigée par l'IA avec notre clé Anthropic), l'agent de code jusqu'à la pull request, l'aperçu par demande.

### Pièges rencontrés

- `e2b.dev` (site et documentation) est bloqué depuis les sessions, même élargies : les faits E2B viennent des fichiers de types du paquet `e2b`.
- Une route GET sans segment dynamique (`/api/runs/context`) est essayée à la construction : sans `await connection()`, Next.js journalise une erreur.
- La sandbox de remplacement démarre avec un environnement vide : pour `npm ci` derrière le proxy des sessions, passer les **noms** des variables de proxy par `LOCAL_SANDBOX_PASS_ENV`.
- En bash, `set -e` est ignoré dans un bloc suivi de `||` : utiliser un sous-shell puis tester `$?`.
- Les valeurs passées par `env:` à une étape GitHub sont affichées avant d'être masquées : masquer le jeton dans une première étape qui le lit dans le fichier d'événement.

## Session 5 — 8 décembre 2026 (étape 5)

### État

- **Étape 4, version en ligne contrôlée** (8 décembre, 10 h 16 UTC, par une session auxiliaire, sur `https://buildswipe.vercel.app`) : `/setup` répond et montre la ligne « Preview sandboxes (E2B) » ; `/api/runs/context` et `/api/runs/result` répondent « non autorisé » (401) sans jeton de tâche ; une valeur en forme de jeton Claude est refusée (422) ; les routes d'aperçu répondent « non configuré » (503) tant que les clés manquent ; la page d'ouverture d'un aperçu répond avec `noindex` ; `/sample` fonctionne.
- **Étape 5 : construite et testée ici, de la demande jusqu'à la carte en attente du CTO, avec les services de remplacement (GitHub, sandbox, API Anthropic). Rien n'a tourné sur les vrais services.**

### Ce qui existe

- **Écran « Requests »** (`/w/<espace>/requests`) : la liste des demandes (les siennes pour un Requester, toutes pour un Validator ou un Admin) et le bouton « New request ».
- **Nouvelle demande** (`/w/<espace>/requests/new`) : un texte libre et le choix du dépôt ; si le dépôt n'est pas prêt (workflows absents, Claude pas connecté), l'écran dit quoi faire.
- **La fiche** : écrite par l'API Anthropic avec notre clé (titre, objectif, critères d'acceptation, hors périmètre, au plus 3 questions). Le Requester répond aux questions, corrige, puis « Confirm and build ». Sans clé ou si l'IA est en panne : la même fiche, à remplir à la main.
- **Suivi** (une page par demande, rafraîchie toutes les 5 secondes) : Building → Preview → Ready, lien vers l'exécution GitHub pour les rôles techniques, et en cas d'échec une phrase qui dit pourquoi (22 causes) avec « Try again ».
- **L'agent de code** : workflow version 3 en deux tâches (décisions 70 à 74). Branche `buildswipe/req-<n>-<titre>`, pull request **en brouillon** au gabarit fixe, ouverte par notre serveur.
- **Aperçu par demande**, démarré tout seul ; « Open preview », « Restart preview ».
- **« Request a change »** (même branche, même pull request, nouvel aperçu) et **« Send to the CTO »** (la demande passe à « en attente du Validator » et les Validators reçoivent une notification).
- Base : tables `requests` et `request_feedback`, plus une colonne de lien dans `previews` et `workflow_jobs` et les chemins protégés dans `repos` (migration `0003_requests`). Deux nouvelles routes pour les écrans (`/api/w/<espace>/requests` et `…/requests/<id>`), trois pour les workflows (`/api/runs/publish`, `/pushed`, `/tick`).

### Vérifié ici

- `npm run check` vert : typage, lint, **326 tests unitaires**, **198 tests de bout en bout** (téléphone + ordinateur ; 4 ignorés comme avant).
- Dans un vrai navigateur, téléphone et ordinateur : demande → fiche de l'IA → confirmation → agent → branche et pull request en brouillon → aperçu ouvert à travers la porte → demande de changement → envoi au CTO → vue de l'Admin ; questions de l'IA ; refus d'un chemin protégé puis « Try again » ; dépôt sans aperçu ; IA en panne et fiche à la main ; Claude non connecté.
- Sécurité : le jeton de tâche ne donne **aucun** jeton GitHub et ne peut pas faire avancer la branche d'une demande vers un commit non contrôlé ; les chemins protégés sont refusés d'après ce que GitHub montre, pas d'après ce que l'exécution annonce ; seule la dernière exécution d'une demande compte ; une autre entreprise reçoit « introuvable » partout ; un Requester ne voit pas les demandes d'un collègue ; un jeton en forme de clé Claude est refusé dans chaque champ et chaque route ; les limites par heure s'appliquent.
- Captures d'écran regardées : fiche, « prêt », échec (téléphone) ; vue Admin (ordinateur).

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. **Une vraie exécution du workflow `build`** : l'écriture de `--allowedTools` dans `claude_args`, le passage du fichier de différences d'une tâche à l'autre, la poussée sur la branche d'attente avec le jeton de la tâche (`contents: write` au niveau de la tâche), la durée réelle.
2. **Que la CI du client se lance** quand notre GitHub App déplace la branche et ouvre la pull request (décision 72), et que la comparaison GitHub accepte des noms de branche avec des barres obliques.
3. **Le vrai appel à l'API Anthropic** (réponse au schéma avec le modèle par défaut) et la qualité des fiches.
4. Les points des sessions 3 et 4 restent ouverts (GitHub App réelle, E2B réel).

### Prochaine étape

Étape 6 : la QA filmée (agent QA, vidéos par critère, lecteur), le stockage des vidéos, les images jointes aux demandes.

### Pièges rencontrés

- **Faille trouvée et corrigée avant tout envoi** : dans la première version, la tâche de publication recevait de notre serveur un jeton d'écriture. Or le jeton de tâche est lisible par la tâche de l'agent (il figure dans les données de l'exécution) : un agent détourné aurait pu le rejouer et obtenir ce jeton. La publication a été refaite (décision 71) : plus aucun jeton ne sort de notre serveur.
- Les faits d'un dépôt (workflows présents, version) n'étaient relus que sur la page du dépôt : après la fusion de la pull request de mise en place, « New request » croyait le dépôt pas prêt. Ils sont maintenant relus quand ils manquent.
- Avec Cache Components, une page « introuvable » découverte après le début de l'envoi répond 200 : les tests vérifient l'élément `not-found`, pas le code.
- `npm run typecheck` (et non `tsc` seul) est nécessaire après l'ajout d'une route : les types `PageProps<…>` sont générés.
- Les tests qui partagent le dépôt Git local de la sandbox de remplacement doivent repartir d'une branche propre (`commitLocalBranch(…, restart)`).


## Session 6 — 8 décembre 2026 (étape 6)

### État

- **Étape 6 : construite et testée ici, de l'aperçu prêt jusqu'aux vidéos regardées par le Requester et l'Admin, avec les services de remplacement (GitHub, sandbox, stockage). Rien n'a tourné sur les vrais services.**
- **Version en ligne des étapes 5 et 6 : non contrôlée.** La session auxiliaire qui peut ouvrir `buildswipe.vercel.app` n'a pas exécuté mes deux dernières demandes (elle attend un accord du fondateur de son côté). Le dernier contrôle en ligne reste celui de l'étape 4 (session 5).

### Ce qui existe

- **Étape « Testing »** dans le suivi d'une demande : dès que l'aperçu est prêt, un workflow `buildswipe-qa.yml` démarre dans le dépôt du client, sur le secret Claude du Requester.
- **L'agent de QA** pilote un vrai navigateur sur l'aperçu, à travers notre seul outil (`src/features/qa/runner/driver.mjs`) : une vidéo par critère, étapes horodatées, verdict `passed` / `failed` / `blocked` avec une raison d'une ligne, un seul nouvel essai, délai 15 min + 2 min par critère (45 au plus).
- **Vidéos** converties en MP4 sur la machine GitHub, envoyées une par une vers notre stockage par lien signé, puis supprimées de la machine. Gardées 30 jours.
- **Stockage** (`src/server/storage`) : Vercel Blob privé, liens signés courts ; un magasin local pour les tests. Nouvelle ligne « QA recordings storage (Vercel Blob) » sur `/setup`.
- **Résultats dans la demande** : score (par exemple 1/2), liste des critères avec verdict et raison, lecteur vidéo (le même qu'à l'étape 1, nourri par de vraies vidéos), boutons **Request a fix** (renvoie l'agent de code avec le rapport) et **Run the tests again** (quand les tests n'ont pas pu tourner).
- **Images jointes** à une demande (3 au plus, 5 Mo, PNG/JPEG/WebP), avant la confirmation ; l'agent de code les reçoit comme fichiers.
- Fichiers de workflow **version 4** (troisième fichier, et téléchargement des images dans le workflow de code).
- Base : tables `qa_runs` et `request_attachments`, colonnes `qa_enabled` et `qa_notes` sur `repos` (migration `0004_qa`). Routes : `/api/runs/qa/start`, `/upload`, `/result` (workflows) ; `/api/w/<espace>/requests/<id>/qa` et `…/attachments` (écrans).

### Vérifié ici

- `npm run check` vert : typage, lint, **369 tests unitaires**, **200 tests de bout en bout** (téléphone + ordinateur ; 4 ignorés comme avant).
- **Les scripts de QA tournent pour de vrai** dans les tests : le pilote est conduit par le client officiel du protocole d'outils, avec un vrai Chromium sur une petite application ; la conversion en MP4 (H.264, 1024×640) et les envois sont réels ; le délai dépassé donne bien des critères `blocked` ; un lien vers un autre site est coupé et le navigateur revient.
- Dans un vrai navigateur, téléphone et ordinateur : demande → aperçu → **Testing** → 1 réussi / 1 échoué → lecteur qui lit la vidéo depuis le stockage → **Request a fix** → nouvel agent → nouveaux tests tous réussis → tests en panne → **Run the tests again** → envoi au CTO → l'Admin voit les verdicts et le lecteur. Ajout, retrait et refus d'images ; l'image arrive dans la tâche de l'agent.
- Sécurité : un « passed » sans vidéo dans notre stockage est gardé « blocked » ; une exécution de code ne peut pas utiliser les routes de QA et inversement ; une ancienne exécution de QA ne peut plus rien envoyer ; une autre entreprise reçoit « introuvable » pour les vidéos et les images ; les liens signés ne valent que pour un fichier ; valeur en forme de clé Claude refusée sur chaque nouvelle route.
- Captures d'écran regardées : résultats des tests, lecteur, images jointes (téléphone).

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. **Une vraie exécution du workflow de QA** : `--mcp-config` et le mode `dontAsk` dans `claude_args`, le refus effectif des outils d'origine, l'installation de Chromium et de `ffmpeg` sur la machine GitHub, la durée réelle, et surtout **la qualité du jugement de l'agent** (ses verdicts sont-ils justes ?).
2. **Vercel Blob réel** : création d'un magasin **privé** (libellés de l'écran non vérifiés), envoi par lien signé depuis la machine GitHub et depuis un navigateur (règles CORS pour les images), lecture d'une vidéo sur iPhone (lecture partielle `Range`), suppression automatique après 30 jours, région du magasin.
3. **E2B réel** : une sandbox qui reste éveillée pendant toute la QA (jusqu'à 45 minutes ; l'offre Hobby limite une session à 1 heure).
4. Les points des sessions 3, 4 et 5 restent ouverts.

### Prochaine étape

Étape 7 : les vraies cartes du deck (demandes en attente du Validator), « What changes » écrit par notre IA à partir du vrai diff, calcul du risque, fusion par le Validator, refus, demande de changements.

### Pièges rencontrés

- Un clic qui mène hors de l'aperçu laissait le navigateur de test sur une page d'erreur vide : le pilote revient maintenant en arrière et le dit à l'agent.
- Après toute modification de `driver.mjs` ou `finish.mjs`, relancer `node scripts/gen-qa-sources.mjs` (un test échoue sinon).
- État combiné des « statuts » GitHub : sans aucun statut, GitHub répond `pending` (lu dans sa documentation) ; à ne pas confondre avec « en cours » à l'étape 7.
- `npm run check` s'arrête au premier échec : un test unitaire rouge empêche les tests de navigateur de tourner. Toujours lire la dernière ligne.
- Une capture « pleine page » est coupée (la page défile dans un cadre) : faire défiler puis capturer la fenêtre.

## Session 7 — 8 décembre 2026 (étape 7)

### État

- **Étape 7 : construite et testée ici, de « Send to CTO » jusqu'à la pull request fusionnée, refusée ou renvoyée à l'agent, avec les services de remplacement (GitHub, IA, sandbox, stockage). Rien n'a tourné sur les vrais services.**
- **Version en ligne : seule la réussite du déploiement est contrôlée** (statut que Vercel écrit sur le commit chez GitHub). Le comportement en ligne des étapes 5, 6 et 7 n'a pas été regardé : il dépend des comptes que le fondateur crée à la fin.

### Ce qui existe

- **Le deck d'un espace montre les vraies cartes** : les demandes envoyées au CTO. Il se met à jour tout seul toutes les 5 secondes. Les cartes d'exemple restent sur `/sample`.
- **Contenu d'une carte, lu sur GitHub par notre serveur** : titre, demandeur, dépôt, âge ; « What changes » (3 lignes au plus, écrites par notre IA à partir du vrai diff, ou des faits comptés si l'IA n'est pas disponible) ; score de QA qui ouvre le lecteur vidéo ; niveau de risque avec ses raisons ; état de la CI du client ; nombre de fichiers et de lignes ; liste des fichiers ; « Open preview » et « View on GitHub ».
- **Risque calculé par des règles fixes** (`src/features/deck/risk.ts`), sans IA.
- **Fusion** (swipe à droite, bouton ou flèche) : 5 secondes pour annuler, puis notre serveur relit GitHub, refuse si la CI échoue ou tourne, s'il y a un conflit, si un test de QA a échoué ou si la branche a bougé ; sinon il fusionne exactement le commit testé (squash par défaut), supprime la branche, détruit la sandbox, prévient le Requester.
- **Refus** (swipe à gauche) : motif obligatoire, pull request fermée, sandbox détruite, le Requester lit le motif sur sa demande.
- **Demande de changements** (swipe vers le haut) : l'agent repart sur la même branche avec le texte du Validator, sur le secret Claude du Requester ; la demande revient ensuite comme une nouvelle carte.
- **Si quelqu'un fusionne ou ferme la pull request directement sur GitHub**, la demande le dit (« Merged on GitHub ») et la carte disparaît.
- **Écran d'une demande** : encadré « Decision » (fusionnée ou refusée, par qui, motif et note), encadré « Changes requested » avec le bouton « Start the changes » quand l'agent n'a pas pu repartir tout de suite.
- **Notifications** : « QA failed » à la place de « Ready to review » quand un test a échoué ; « Changes requested » ; « Merged » ; « Rejected ». Le lien d'une notification « New card » ouvre le deck sur cette carte.
- Base : colonnes `card`, `card_at`, `decision`, `decided_by`, `decision_reason`, `decision_note` sur `requests`, `merge_method` sur `repos`, table `decisions` (migration `0005_cards`). Routes : `/api/w/<espace>/cards` et `/api/w/<espace>/cards/<id>/decision`. L'App GitHub écoute deux événements de plus (`check_suite`, `status`).

### Vérifié ici

- `npm run check` vert : typage, lint, **406 tests unitaires**, **208 tests de bout en bout** (téléphone + ordinateur ; 4 ignorés comme avant).
- Dans un vrai navigateur, téléphone et ordinateur : la carte arrive sans recharger ; CI en échec → la carte résiste et le serveur refuse aussi ; annulation dans les 5 secondes → rien n'est envoyé à GitHub ; fusion → pull request fusionnée chez le faux GitHub avec le bon titre ; refus avec motif → pull request fermée, motif lu par le Requester ; demande de changements → nouvel agent sur le secret du Requester, puis nouvelle carte ; test de QA échoué → fusion impossible par touche, bouton ou appel direct au serveur ; lecteur vidéo ouvert depuis la carte ; fusion faite sur GitHub → la carte disparaît.
- Côté serveur : un Requester ou une autre entreprise ne peut ni voir les cartes ni décider ; la même décision envoyée deux fois n'est exécutée qu'une fois ; un second Validator reçoit « déjà traitée » ; une décision coupée en plein milieu est terminée sans double fusion ; une décision prise sur un ancien tour ne touche pas le nouveau code ; la sandbox est bien détruite après fusion ; le diff voyage vers l'IA comme donnée (un fichier qui contient « ignore tes règles » reste une donnée) ; le résumé n'est écrit qu'une fois par commit.
- Captures d'écran regardées : carte réelle (téléphone et ordinateur), deck vide, demande fusionnée, demande refusée.

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. **Une vraie fusion** par l'App GitHub : `PUT …/merge` avec le commit attendu, suppression de la branche, et ce que GitHub répond quand une règle de protection de branche l'interdit.
2. **Sortie du brouillon** par l'appel GraphQL `markPullRequestReadyForReview` avec un jeton d'installation limité à `pull_requests: write` (lu dans la documentation, jamais essayé).
3. **Les webhooks `check_suite` et `status`** arrivent bien à l'App (ils sont dans le manifeste ; l'App n'est pas encore créée).
4. **La qualité des résumés « What changes »** écrits par le vrai modèle, et leur coût.
5. **La fluidité du deck avec de vraies cartes sur un vrai téléphone.**
6. Les points des sessions 3 à 6 restent ouverts.

### Prochaine étape

Étape 8 : réglages par dépôt (chemins protégés, taille maximale du diff, méthode de fusion, Validators autorisés, QA oui/non), page du journal d'audit avec export CSV, bouton « Load demo data », `docs/SECURITE.md`. Puis la liste des tâches manuelles du fondateur, une par une.

### Pièges rencontrés

- Une touche pressée pendant l'animation de fermeture d'un panneau (lecteur vidéo, motif de refus) était perdue : le panneau garde le focus un instant et arrête les touches. Le deck écoute maintenant le clavier « en phase de capture ».
- GitHub répond `pending` pour un commit **sans aucun statut** : sans regarder le nombre de statuts, toutes les cartes des dépôts sans CI seraient restées bloquées.
- Le faux GitHub renvoie des copies des pull requests : pour en modifier une dans un test, passer par `setPullState`.
- Un Validator n'a pas de lien « Requests » dans la barre (il a « Deck », « Team », « Settings ») : ne pas l'utiliser dans un test de Validator.

## Session 8 — 8 décembre 2026 (étape 8)

### État

- **Étape 8 : construite et testée ici avec les services de remplacement. C'est la dernière étape du plan : tout le code du MVP est écrit.**
- **Rien n'a encore tourné sur les vrais services.** Le MVP n'est donc pas « terminé » au sens du brief (§10) : il le sera quand le parcours complet aura été fait sur le dépôt de démonstration, en production, depuis un téléphone. Cela dépend des tâches manuelles du fondateur (`docs/COMPTES.md`).
- **Version en ligne : seule la réussite du déploiement est contrôlée.**

### Ce qui existe

- **Page « Rules » d'un dépôt** (Admin uniquement, depuis la page du dépôt) : chemins protégés (un motif par ligne, valeurs par défaut préremplies, dossiers sensibles du dépôt proposés), taille maximale d'un changement en lignes (2 000 par défaut), méthode de fusion (squash, merge, rebase), Validators autorisés (tous, ou une liste), QA filmée oui ou non, notes pour le testeur.
- **Ces réglages sont appliqués par le serveur** : un changement trop gros n'est pas publié et le Requester lit pourquoi ; un chemin protégé ajouté bloque l'agent ; la fusion utilise la méthode choisie ; seuls les Validators de la liste voient les cartes du dépôt, sont prévenus et décident.
- **Journal d'audit** : page « Audit log » (Settings → Audit log) pour les Admins et les Validators. Qui a demandé, confirmé, envoyé, fusionné, refusé, changé un réglage, et quand. Rien n'y est modifiable. **Export CSV**.
- **La destruction de la sandbox** après une fusion ou un refus est écrite au journal.
- **Mode démonstration** : Settings → « Load demo data » (Admin uniquement) met dans le deck cinq cartes d'exemple marquées « Sample », avec de vraies vidéos de QA. Aucune décision sur ces cartes ne touche un dépôt. « Remove demo data » les enlève.
- **E-mail en complément des notifications**, envoyé seulement si une clé Resend et une adresse d'expédition sont configurées. Facultatif.
- **`docs/SECURITE.md`** : ce qui est protégé (avec le test qui le prouve), ce qui ne l'est pas encore (15 points), ce qu'un développeur humain doit relire avant le premier client payant (14 points), et ce qu'il faut vérifier avec les vrais comptes.
- Base : colonnes `max_diff_lines` et `validator_ids` sur `repos`, `demo_at` sur `orgs` (migration `0006_settings`). Routes : `PATCH /api/w/<espace>/repos/<id>`, `/api/w/<espace>/audit`, `/api/w/<espace>/audit/export`, `/api/w/<espace>/demo`. Nouvelle permission `audit.view`. Les fichiers de workflow ne changent pas (version 4).

### Vérifié ici

- `npm run check` vert : typage, lint, **439 tests unitaires**, **214 tests de bout en bout** (téléphone + ordinateur ; 4 ignorés comme avant).
- Dans un vrai navigateur, téléphone et ordinateur : un Admin règle un dépôt (rebase, 60 lignes, une seule Validator, un dossier détecté ajouté), les réglages restent après rechargement ; une demande trop grosse et une demande qui touche le dossier protégé sont refusées et expliquées ; la carte n'arrive que chez la Validator de la liste ; l'Admin hors liste reçoit un refus du serveur ; la fusion part en « rebase » ; le journal d'audit montre toute l'histoire ; le fichier CSV se télécharge avec les bonnes lignes ; un Requester n'a ni journal ni page de réglages.
- Mode démo dans un vrai navigateur : les cinq cartes arrivent toutes seules chez la Validator, marquées « Sample » ; une vraie vidéo se lit ; fusionner une carte d'exemple n'appelle que la route d'exemple ; « Remove demo data » vide le deck de tout le monde.
- Côté serveur : un Validator, un Requester ou une autre entreprise ne peut ni lire ni changer les réglages ; la liste des Validators refuse un Requester, un inconnu, un membre d'une autre entreprise et une liste vide ; le journal se lit page par page sans perdre ni répéter de ligne ; un curseur fabriqué est refusé ; une cellule CSV commençant par `=` est neutralisée ; l'e-mail n'est envoyé ni en double, ni pendant les heures calmes, ni quand les notifications sont coupées.
- Captures d'écran regardées (téléphone et ordinateur, clair et sombre) : page d'un dépôt, « Rules », réglages avec « Demo data », journal d'audit, deck avec les cartes d'exemple. Rien hors du système de design.

### À vérifier avec les vrais comptes (rien de ceci n'a tourné en vrai)

1. **Le parcours complet du brief §10**, sur le dépôt de démonstration, en production, depuis un téléphone :
   1. se connecter comme Requester, relier son abonnement Claude, écrire « Add a button to export the list as CSV » ;
   2. confirmer la fiche ;
   3. suivre l'avancement, ouvrir l'aperçu, cliquer sur le nouveau bouton ;
   4. regarder les vidéos de QA ;
   5. envoyer au CTO ;
   6. comme Validator : recevoir la notification, ouvrir la carte, regarder la QA, swiper à droite ;
   7. constater sur GitHub que la pull request est fusionnée, que la sandbox est détruite, et lire l'histoire dans « Audit log ».
   Puis : refuser une autre demande avec un motif ; demander un ajustement sur une troisième ; vérifier qu'une demande dont un test de QA échoue ne peut pas être fusionnée d'un swipe.
2. **La lecture de la liste des dossiers** d'un vrai dépôt par l'App GitHub (page « Rules », encadré « Found in this repository »).
3. **Le nombre de lignes** que GitHub renvoie pour un vrai commit (limite de taille).
4. **Resend**, si le fondateur le configure : envoi réel, domaine vérifié, limites de l'offre gratuite.
5. Tous les points « à vérifier avec les vrais comptes » des sessions 3 à 7, et `docs/SECURITE.md` §4.

### Prochaine étape

Le code est fini. Il reste **les tâches manuelles du fondateur**, à donner une par une dans l'ordre de `docs/COMPTES.md` (« Vos tâches, dans l'ordre »), en attendant sa confirmation entre chacune. Ensuite : faire ensemble le parcours du point 1 ci-dessus, et corriger ce que les vrais services révéleront.

### Pièges rencontrés

- Pendant les 5 secondes d'annulation, la ligne « N cards waiting » du deck est remplacée par la barre d'annulation : dans un test, lire le compteur de la barre de navigation à ce moment-là.
- GitHub lit un arbre par identifiant de commit ou par nom de branche ; le faux GitHub ne connaissait que les branches.
- Le site de documentation de Resend n'est pas lisible depuis les sessions : l'API a été lue dans le kit officiel `resend`.
- `toEqual` de Vitest compte une propriété présente même si elle vaut `false` : la réponse de `notifyUser` ne mentionne l'e-mail que là où l'e-mail existe.
