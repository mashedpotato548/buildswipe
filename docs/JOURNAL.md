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
