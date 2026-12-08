# Décisions

Chaque choix fait sans vous demander est noté ici, avec sa raison. Les faits tirés des documentations portent leur niveau de vérification :

- **[lu]** = page officielle lue directement (le 6 décembre 2026 pour l'étape 1, le 7 décembre 2026 pour l'étape 2) ;
- **[résumé]** = connu seulement par un résumé de moteur de recherche (le site était bloqué par le réseau de la session) : **à relire avant de s'appuyer dessus** ;
- **[code]** = lu dans le code ou la documentation livrés avec la bibliothèque installée.

## 1. Choix techniques de l'étape 1

| # | Décision | Pourquoi |
|---|---|---|
| 1 | Next.js 16.5, React 19.3, Tailwind 4.3, Motion 15, Vitest 5 (dernières versions stables) **[code]** | Versions actuelles, documentation livrée avec le paquet. |
| 2 | **Base UI directement, sans passer par le site de shadcn/ui.** Les composants sont rangés comme shadcn le ferait (`src/components/ui/`). | Le site `ui.shadcn.com` est bloqué par le réseau de cette session. shadcn/ui s'appuie désormais sur Base UI par défaut **[code]**, et le brief demande de tout redessiner : le résultat est le même. On pourra utiliser l'outil shadcn plus tard sans rien casser. |
| 3 | **Geste de swipe écrit à la main** (événements pointeur + valeurs Motion), au lieu du `drag` tout fait de Motion. | Contrôle exact de la résistance (fusion interdite), de la zone de bord (geste « retour »), du seuil distance + vitesse, et aucun rendu React pendant le geste. Les ressorts et les valeurs animées restent ceux de Motion. |
| 4 | **Jetons définis une fois** dans `src/design/tokens.ts`, recopiés dans `globals.css`, avec un test qui échoue s'ils divergent. Les échelles par défaut de Tailwind sont vidées : une couleur, taille ou arrondi hors système n'a pas de classe. | « À définir une fois et à ne jamais contourner. » |
| 5 | Deux ajouts aux huit jetons : `scrim` (voile noir derrière un panneau, toujours avec opacité) et l'ombre unique `drag`. | Nécessaires au fonctionnement ; aucune autre couleur. |
| 6 | Grille : `1` = 8 px dans Tailwind (`p-2` = 16 px). Demi-pas de 4 px autorisé pour le détail. | Rend la grille de 8 px automatique. |
| 7 | **Annulation 5 secondes sur l'appareil.** La décision attend 5 s, est sauvegardée sur le téléphone, puis envoyée avec une clé unique (anti-doublon). Si on quitte la page, elle part tout de suite ; si l'envoi échoue, elle repart à la prochaine ouverture. | Rien d'irréversible avant la fin du délai ; jamais perdue ; jamais exécutée deux fois. **Point ouvert pour l'étape 7** : faire tenir ce délai côté serveur (voir `PLUS_TARD.md`). |
| 8 | Refus et « demander des changements » : la carte revient au centre, un panneau s'ouvre, et elle ne part qu'une fois le motif confirmé. | Le motif est obligatoire ; on ne veut pas d'une carte partie sans motif. |
| 9 | La fusion bloquée est appliquée **deux fois** : par le geste (la carte résiste) et par la mémoire du deck (refus même si l'interface était contournée). Le serveur l'appliquera une troisième fois à l'étape 7. | L'interface n'est jamais la seule protection. |
| 10 | Le deck s'affiche uniquement dans le navigateur (squelette envoyé par le serveur). | Il dépend de ce qui est sauvegardé sur l'appareil et de l'heure. À revoir à l'étape 7 quand les cartes viendront du serveur (objectif < 1 s sur 4G). |
| 11 | PWA : manifeste et icônes maintenant ; le *service worker* arrive à l'étape 2 avec les notifications. | L'installation sur l'écran d'accueil n'en a pas besoin ; les notifications, si. |
| 12 | Playwright fixé à la version 1.63.0. | C'est la version du navigateur déjà installé dans les sessions de travail. |
| 13 | Vidéos de démonstration : vraies captures d'un navigateur sur une petite application d'exemple (`public/demo/app`), en MP4 H.264 pour iPhone et Android. | Sert à l'étape 1 et au futur mode démonstration (6.13). « Open preview » des cartes d'exemple ouvre cette application. |
| 14 | Garde-fou `claude-credentials.ts` : toute valeur ressemblant à un jeton Claude (`sk-ant-…`) est refusée par la route existante, avec tests. | Exigence 5.1 et 7. Le motif exact est à revérifier à l'étape 3. |
| 15 | Région Vercel : Francfort (`fra1`) dans `vercel.json` **[lu]**, confirmée sur le site en ligne (la fonction répond depuis `fra1`). | Au plus près du Maroc. |
| 16 | Nom affiché : « BuildSwipe » (choisi par le fondateur le 7 décembre 2026), à un seul endroit (`src/i18n/messages/en.ts`). | Changement en une ligne. |

## 1 bis. Réponses du fondateur (7 décembre 2026)

- **Tout gratuit pour l'instant** ; on verra plus tard s'il faut payer pour améliorer.
- Dépôt GitHub à rendre **privé** (seul le fondateur peut le faire : la session n'a pas le droit de changer les réglages du dépôt).
- **Rôles rangés dans notre base**, pas dans l'option payante de Clerk.
- **Mode « abonnement » testé d'abord** ; la confirmation écrite d'Anthropic reste à obtenir avant tout client (section 2).
- GitHub App et dépôt de démonstration : sous le **compte GitHub personnel gratuit** du fondateur (pas d'organisation à créer pour l'instant). À revoir au premier client.
- Adresse du site : `https://buildswipe.vercel.app`. Rendu et fluidité de l'étape 1 validés.
- **Toutes les tâches manuelles du fondateur sont reportées à la fin du développement** (décidé le 7 décembre 2026). Conséquences : les étapes 3 à 8 s'enchaînent sans attendre de validation ; tout est essayé ici contre des services **simulés** (faux GitHub, etc.) ; chaque entrée du journal sépare « vérifié ici » et « à vérifier avec vos comptes » ; des ajustements sont probables au moment de brancher les vrais comptes. La liste complète des tâches manuelles est tenue à jour à la fin de `docs/COMPTES.md`.

## 1 ter. Choix techniques de l'étape 2

| # | Décision | Pourquoi |
|---|---|---|
| 17 | **Clerk sert uniquement à savoir qui est connecté** (compte, e-mail vérifié). Espaces de travail, membres, rôles et invitations vivent dans **notre** base. La fonction « Organizations » de Clerk n'est pas utilisée. | Les rôles personnalisés de Clerk coûtent 100 $/mois **[lu]**. Nos règles de permission sont ainsi testables sans Clerk, et on peut changer de fournisseur de connexion sans toucher aux données. |
| 18 | Clerk en **instance « Development »** pour la phase de test. | Une instance « Production » exige un nom de domaine qui nous appartient ; `buildswipe.vercel.app` ne convient pas **[lu]**. Limites : 100 utilisateurs, 100 e-mails par mois, bandeau « Development mode », Clerk écrit « Never deploy a development environment to production ». **Avant le premier vrai client : acheter un domaine (≈ 10–15 $/an) et passer en instance Production.** |
| 19 | **Invitations sans lien secret.** Une invitation = (espace, e-mail, rôle). Seule la personne connectée avec cet e-mail **vérifié** la voit et peut l'accepter. Valable 14 jours, annulable. | Rien à voler dans un e-mail transféré ; pas de jeton à stocker. L'e-mail est relu chez Clerk au moment d'accepter. |
| 20 | E-mail d'invitation envoyé par Clerk (gratuit) « au mieux » ; si l'envoi échoue, l'écran dit à l'Admin de partager lui-même l'adresse du site. | Pas de service d'e-mail payant ni de domaine. Resend reste une option pour plus tard (clé + domaine nécessaires). |
| 21 | **Isolation entre entreprises par construction** : tout service d'espace de travail exige un « Scope », un objet que seul `resolveScope` peut fabriquer après avoir vérifié l'appartenance. Chaque requête filtre par `org_id`. Un non-membre reçoit « introuvable » (404), comme si l'espace n'existait pas. | Exigence §7. Oublier le filtre devient une erreur de typage, pas une fuite. Tests : `tests/unit/server/tenant-isolation.test.ts`, `tests/e2e/security.spec.ts`. |
| 22 | Permissions décrites une seule fois (`src/features/access/roles.ts`) et vérifiées **sur le serveur** dans chaque route et chaque page. L'interface ne fait que masquer. Un espace garde toujours au moins un Admin (verrou en base pendant le changement). | Exigence §7. |
| 23 | Toutes les routes passent par une enveloppe unique (`src/server/http.ts`) : même origine obligatoire, corps JSON ≤ 16 Ko, **garde-fou jetons Claude avant tout**, session, validation stricte des champs, erreurs sans détail technique. Un test parcourt les fichiers de routes et échoue si l'une n'utilise pas l'enveloppe. | Une seule porte à surveiller. |
| 24 | Base : pilote `pg` + adresse « pooled » de Neon + `attachDatabasePool` de Vercel **[lu]** ; Drizzle 0.45 (stable ; la 1.0 est encore en version candidate) ; migrations versionnées dans `drizzle/`, appliquées **à chaque déploiement** par `scripts/migrate.mjs` (ne fait rien sans base). | Recommandation actuelle de Neon avec Vercel. Les migrations ne dépendent d'aucune manipulation manuelle. |
| 25 | Tests : vraie base Postgres en mémoire (PGlite) avec les vraies migrations ; les tests de bout en bout parlent à cette base par le vrai pilote. | Les tests d'isolation tournent sur du vrai SQL, sans compte externe. |
| 26 | **Connexion de test** (`E2E_AUTH_SECRET`) : cookie signé qui remplace Clerk dans les tests. Refusée dès que l'application tourne sur Vercel, même si la variable y est posée par erreur. | Tester les rôles sans dépendre de Clerk. Test dédié sur le refus. |
| 27 | Limites de fréquence stockées en base (créer un espace : 5/jour ; inviter : 30/h ; notification d'essai : 5/min ; enregistrer un appareil : 20/h). Journal d'audit en ajout seul dès maintenant (page de consultation à l'étape 8). | Exigence §7, sans service supplémentaire. |
| 28 | **Notifications push** : nos propres clés (VAPID), bibliothèque `web-push`, aucun tiers payant. Une notification par changement d'état (clé unique en base) ; au-delà d'une dans la même minute, elles se regroupent en une seule. Heures calmes par utilisateur, dans son fuseau. Adresses d'envoi limitées aux services connus (Google, Mozilla, Microsoft, Apple). 8 appareils au plus par personne. | Exigence 6.11. La liste d'adresses empêche qu'on nous fasse appeler une adresse interne. |
| 29 | Une notification retenue pendant les heures calmes **n'est pas renvoyée plus tard** ; le badge de l'application reste à jour. | Le plus simple. Rattrapage noté dans `PLUS_TARD.md`. |
| 30 | **Page `/setup`** : affiche ce qui reste à brancher et fabrique la paire de clés de notification **dans le navigateur du fondateur**. Elle disparaît (404) une fois tout branché. | La clé privée ne passe ni par la discussion ni par notre serveur. |
| 31 | `/sample` : le deck d'exemple, public. `/deck` et `/` redirigent selon la session. Sans connexion configurée, l'application le dit et renvoie vers l'exemple. | Le site reste utilisable tant que les comptes ne sont pas branchés. |
| 32 | Le lien d'une notification (`?card=…`) ouvre le deck ; l'ouverture **sur la carte précise** viendra avec les vraies cartes (étape 7). | Il n'y a pas encore de vraie carte. |
| 33 | Sécurité au niveau des lignes de Postgres (RLS) non utilisée. | Le « Scope » couvre le besoin ; RLS est un durcissement possible (`PLUS_TARD.md`). |
| 34 | `npm audit` signale 4 alertes « modérées » dans un outil de développement (`drizzle-kit` → `esbuild`). | Non livré en production ; à réévaluer à la sortie de Drizzle 1.0. |

## 1 quater. Choix techniques de l'étape 3

| # | Choix | Pourquoi |
|---|---|---|
| 35 | **Client GitHub écrit à la main** (une douzaine d'appels, `src/server/github/client.ts`), sans la bibliothèque Octokit. | Peu d'appels, chacun demande un jeton limité à **un dépôt** et aux **permissions de cette opération** ; aucun jeton GitHub n'est stocké ni journalisé. |
| 36 | **La connexion ne fait jamais confiance à un identifiant trouvé dans une adresse.** L'Admin clique « Connect GitHub », autorise notre App chez GitHub, et c'est GitHub qui nous dit quels dépôts il **administre** parmi ceux où l'App est installée. Il choisit ensuite dans cette liste, valable 15 minutes. | La documentation GitHub prévient que l'`installation_id` ajouté à l'adresse de retour peut être falsifié **[lu]**. Sans cette précaution, n'importe qui pourrait brancher le dépôt d'un autre. |
| 37 | Un dépôt appartient à **un seul espace de travail** ; s'il est déjà pris ailleurs, l'écran dit « In another workspace » sans dire lequel. | Isolation entre entreprises ; pas de fuite d'information. |
| 38 | **Un seul secret racine `APP_SECRET`**, dont on dérive une clé par usage (lien de connexion GitHub, puis jetons des workflows, liens d'aperçu, chiffrement). | Une seule valeur à poser dans Vercel au lieu de quatre. Remplace `PREVIEW_SECRETS_KEY` et `PREVIEW_TOKEN_SECRET` prévus au départ. |
| 39 | Les deux fichiers de workflow sont **fabriqués par notre serveur**, numérotés (`# buildswipe-workflow: build v1`) et proposés par **pull request** ; un humain la fusionne sur GitHub. La liste de contrôle dit « à mettre à jour » quand une version plus récente existe. | Le CTO lit ce qui entre dans son dépôt ; BuildSwipe ne fusionne jamais rien lui-même. |
| 40 | Le workflow ne se lance **que par notre déclenchement** (`workflow_dispatch`), avec un accès **en lecture seule** au code à cette étape, et lit le jeton Claude dans les secrets du dépôt ; nous n'envoyons que le **nom** du secret. | Brief §5.1 : aucun jeton ne passe par nous. |
| 41 | Le nom du secret commence obligatoirement par **`CLAUDE_TOKEN_`** (contrôlé dans l'application **et** dans le workflow) ; un nom = une seule personne par dépôt. | Sans le préfixe, on pourrait faire lire au workflow un autre secret du dépôt (mot de passe de base, clé de paiement). Sans l'unicité, on pourrait coder sur l'abonnement d'un collègue. |
| 42 | **« Run a test »** lance une vraie exécution courte dans GitHub Actions du client. Le résultat arrive par webhook ; le verdict est **relu chez GitHub** (on ne croit pas le contenu du webhook) ; sans webhook, l'écran redemande à GitHub après 20 secondes ; échec « pas de réponse » après 10 minutes. Chaque échec a sa phrase : secret absent, nom invalide, jeton refusé par Claude, fichiers de workflow absents. | Brief §5.1 : vert ou rouge, avec un message clair. |
| 43 | **Pas de permission « Secrets »** : nous ne lisons ni la liste ni la valeur des secrets. La seule vérification est le test ci-dessus. | Moins de pouvoir demandé = moins de risque ; un secret présent mais expiré serait de toute façon « vert » à tort. |
| 44 | Webhooks : signature vérifiée sur les octets exacts **avant** toute lecture ; chaque livraison n'est appliquée qu'une fois ; nous n'en gardons que des identifiants et des numéros, **aucun texte libre** (un test place un faux jeton Claude dans une pull request et vérifie qu'aucune table ne le contient). | Brief §7 et §6.8. C'est la seule porte qui ne peut pas refuser un contenu : GitHub renverrait la livraison sans fin. |
| 45 | **Création de la GitHub App en un clic depuis `/setup`** (procédure « App Manifest » de GitHub **[lu]**) : la page envoie la description de l'App à GitHub, le fondateur confirme, GitHub renvoie les six valeurs à poser dans Vercel. Elles sont affichées une fois et jamais enregistrées. | Évite de recopier à la main une vingtaine de réglages et de cocher sept permissions. |
| 46 | App créée **privée** (installable seulement sur le compte du fondateur) pour la phase de test. | À rendre publique au premier client extérieur. |
| 47 | Le **dépôt de démonstration** (« Atlas Trading », suivi de commandes) vit pour l'instant dans le dossier `demo-repo/` de ce dépôt. | La session n'a pas le droit de créer un dépôt. À la fin, le fondateur crée un dépôt vide `buildswipe-demo` et j'y pousse ce dossier. |
| 48 | Le réglage `credential_mode` (abonnement / clé API) existe en base et dans le workflow ; l'écran pour le changer arrive avec les réglages (étape 8). En mode clé API, le secret s'appelle `ANTHROPIC_API_KEY` et appartient au client. | Brief §5.1 : prévu dès maintenant, pour basculer sans réécriture. |
| 49 | **Prévu pour l'étape 5** : l'agent Claude tournera avec un jeton GitHub **en lecture seule** ; une étape distincte et fixe du workflow poussera la branche et ouvrira la pull request avec un jeton court, limité au dépôt, sans la permission « workflows ». | La CI du client se déclenche (un envoi fait avec le jeton par défaut ne la déclenche pas **[lu]**), l'agent ne détient jamais de jeton d'écriture, et il ne peut pas modifier les workflows du client. |
| 50 | Tests : un **faux GitHub** écrit d'après la documentation (il refuse un appel fait avec trop peu de permissions, comme le vrai) ; les tests de bout en bout démarrent aussi une deuxième copie de l'application **sans aucun réglage**, pour essayer `/setup` comme au premier jour. | Tout l'étage GitHub est essayé sans compte. Ce n'est pas GitHub : voir « non vérifié » dans le journal. |

## 1 quinquies. Choix techniques de l'étape 4

| # | Choix | Pourquoi |
|---|---|---|
| 51 | **L'aperçu passe par une interface « fournisseur de sandbox »** (`src/server/sandbox/types.ts`) avec deux réalisations : E2B (production) et un remplaçant local qui lance de vrais processus dans un dossier (tests uniquement, ignoré sur Vercel). | E2B n'est pas joignable depuis les sessions de développement : tout le reste (scripts, « porte », délais, limites) est essayé pour de vrai, et un changement de fournisseur (Daytona) ne toucherait qu'un fichier. |
| 52 | **Aucun processus long chez nous.** Le serveur dépose deux scripts dans la sandbox (récupérer le code, puis services → installation → base et données → construction → démarrage → attente d'une réponse), qui tournent seuls et écrivent leur état dans un fichier. Chaque rafraîchissement de l'écran (5 s) lit cet état et fait avancer l'aperçu d'un cran. | Brief §4 : rien ne tourne plus de quelques secondes sur Vercel. Deux écrans ouverts en même temps ne lancent rien en double (mise à jour conditionnelle). |
| 53 | Délais : 25 minutes au plus pour démarrer (sinon « Timed out ») ; mise en pause après 15 minutes sans visite ; destruction après 7 jours ; un aperçu sans sandbox après 2 minutes est déclaré en échec. | Brief §6.6. |
| 54 | **La configuration est un JSON strict** (`src/features/preview/config.ts`) : environnement d'exécution (Node 20/22/24, Python, PHP), dossier, commandes d'installation / base et données / construction / démarrage, port, chemin de santé, services (PostgreSQL, Redis), variables. Chaque variable a une origine : valeur fixe (non secrète), valeur fabriquée dans la sandbox (adresse de la base, de Redis, de l'aperçu, secret aléatoire), **valeur de test à saisir**, ou désactivée. | Un seul format relu par le CTO, par l'agent et par les scripts ; rien d'autre n'est accepté. |
| 55 | **L'agent de configuration tourne dans GitHub Actions du client**, avec le secret Claude de l'Admin, dans notre fichier de workflow **version 2** (tâche `preview-config`). Il n'a que les outils de lecture (`Read`, `Glob`, `Grep`) ; pas de commande, pas d'écriture, pas d'accès au web. Sa réponse est contrainte par un schéma JSON et **revalidée chez nous** avant d'être enregistrée comme « proposition de l'agent ». | Brief §6.3 et §7 : le contenu du dépôt est une donnée non fiable. Un dépôt piégé peut au pire produire une mauvaise proposition, que le CTO relit avant tout test. |
| 56 | **Jeton de tâche** : chaque exécution reçoit un jeton signé, valable 30 minutes, lié à **une seule tâche**. Le workflow s'en sert pour lire sa consigne (`GET /api/runs/context`) et rendre sa réponse (`POST /api/runs/result`) ; une réponse n'est acceptée qu'une fois. Le jeton est masqué dans les journaux GitHub dès la première étape. | Brief §6.5 (« jeton signé à courte durée, lié à une seule demande »). Servira tel quel à l'agent de code (étape 5). |
| 57 | **Valeurs de test** : chiffrées une par une (AES-256-GCM, clé dérivée d'`APP_SECRET`, liées au dépôt et au nom de la variable), jamais renvoyées au navigateur (l'écran sait seulement « saisie » ou « manquante »), déchiffrées uniquement au moment d'écrire le fichier d'environnement dans la sandbox de ce dépôt. Toute modification de la configuration ou d'une valeur annule le dernier « Healthy ». | Brief §6.3 et §7. |
| 58 | **Avertissement « Use test values only. Never production secrets or production data. »** affiché en tête de l'écran, sans bouton pour le fermer. | Brief §6.3. |
| 59 | **La « porte » de l'aperçu** : dans la sandbox, un petit relais est le seul port ouvert vers l'extérieur. On n'entre qu'avec un lien fabriqué par notre serveur pour un membre de l'espace (valable 60 secondes, signé avec une clé propre à cet aperçu) ; le relais pose alors un cookie de 12 heures. Toute réponse porte « ne pas indexer ». Le port de l'application elle-même est fermé à l'extérieur ; **si cette fermeture échoue, l'aperçu échoue** plutôt que de rester ouvert. | Brief §6.6 et §7 : adresse difficile à deviner **et** protégée, réservée aux membres, jamais indexée. |
| 60 | Dans la sandbox, les commandes du dépôt tournent sous un **utilisateur sans privilèges** ; le jeton GitHub qui récupère le code (lecture seule, un seul dépôt, une heure) n'existe que dans l'environnement de cette seule commande et n'est jamais écrit sur disque. La sandbox ne reçoit aucune adresse ni clé de nos systèmes. | Brief §7 : la sandbox reçoit le code et sa configuration d'aperçu, rien d'autre. |
| 61 | **Journaux** : la fin de chaque étape (16 000 caractères) est gardée en base, après remplacement par `•••` de chaque valeur de test, de chaque secret fabriqué et de tout ce qui ressemble à une clé Claude. « Ask the agent to fix » envoie ces journaux masqués à l'agent, comme données. | Brief §6.3 et §7 : aucun secret dans les journaux. |
| 62 | **Limites** : 3 sandboxes actives par entreprise (6 depuis l'étape 5, décision 77) ; 20 démarrages par heure et par entreprise ; 10 analyses par heure ; 120 ouvertures d'aperçu par heure et par personne. | Brief §7. Offre gratuite d'E2B. |
| 63 | Dans la liste de contrôle du dépôt, l'aperçu est un **conseil**, jamais un blocage. Un dépôt jugé « non adapté » par l'agent l'affiche avec sa raison ; le CTO peut passer outre. | Brief §6.3 : les demandes restent possibles sans aperçu ni QA. |
| 64 | **Gabarit E2B** décrit dans `e2b/template.mjs` : Ubuntu 24.04, Node 20/22/24, Python 3, PHP + Composer, PostgreSQL, Redis, Git. PostgreSQL et Redis démarrent dans la sandbox, à la demande, sur l'adresse locale uniquement. | Brief §6.3. À construire une fois avec la clé E2B (`COMPTES.md` §11). |
| 65 | **Pas de bascule vers Daytona.** Rien de bloquant lu dans le kit E2B (pause, reprise et durée de vie couvrent le besoin ; l'offre gratuite limite une sandbox à 1 heure d'affilée, ce que la pause contourne). Mais **rien n'a tourné sur le vrai E2B** : voir le journal. | Brief §4 : comparer et proposer **avant** de changer ; pas de raison à ce jour. |

## 1 sexies. Choix techniques de l'étape 5

| # | Choix | Pourquoi |
|---|---|---|
| 66 | **Une seule machine à états** (`src/features/requests/machine.ts`) dit quel état peut suivre quel autre. Chaque changement en base est une mise à jour conditionnelle sur l'état courant. | Brief §6.8. Un webhook reçu deux fois, un écran et un workflow qui arrivent en même temps ne peuvent pas appliquer deux fois la même étape. Aucun chemin ne mène à « merged » sans la décision d'un Validator (un test parcourt toutes les combinaisons). |
| 67 | **La fiche est écrite par l'API Anthropic avec notre clé**, modèle par défaut `claude-haiku-5-5` (variable `ANTHROPIC_MODEL`), par le kit officiel `@anthropic-ai/sdk`, avec une réponse contrainte par un schéma. Nos consignes sont une constante ; ce que la personne a tapé voyage à part, dans un bloc `<data>` qu'elle ne peut pas refermer. | Brief §5 (modèle rapide et économique, identifiant en variable) et §7 (séparer consignes et données). |
| 68 | **Sans IA, la demande continue** : clé absente, service en panne, refus, réponse illisible ou quota dépassé → le Requester remplit la fiche à la main, pré-remplie avec ses propres mots. | Une demande n'est jamais bloquée par l'IA. |
| 69 | Fiche : titre, objectif, 1 à 8 critères d'acceptation, 0 à 6 « hors périmètre », au plus 3 questions. Seules les réponses à des questions réellement posées sont gardées. Après confirmation, la fiche ne change plus. | Brief §6.4. L'agent travaille sur ce que le Requester a confirmé. |
| 70 | **Fichiers de workflow version 3 : l'agent de code tourne en deux tâches.** La première lance Claude Code avec une liste stricte d'outils (lecture, édition, gestionnaires de paquets et tests ; ni `git push`, ni `curl`, ni web), 150 tours au plus, 30 minutes au plus, et **aucun droit d'écriture** sur le dépôt. Son travail sort sous forme d'un fichier de différences. La seconde, sur une machine neuve que l'agent n'a jamais touchée, applique ce fichier. | Brief §6.5. Les règles de permission de Claude Code ne sont pas une frontière de sécurité (sa documentation le dit) : la frontière, c'est que la machine de l'agent n'a aucun jeton qui écrit. |
| 71 | **Aucun jeton d'écriture ne sort de notre serveur.** La seconde tâche pousse le commit sur une branche d'attente (`buildswipe/staged/req-…`) avec le jeton GitHub Actions de sa propre tâche (seul droit d'écriture du fichier ; GitHub lui interdit de modifier un workflow). Notre serveur lit alors ce commit **sur GitHub**, compare avec la branche par défaut, refuse les chemins protégés, puis déplace lui-même la branche `buildswipe/req-…` et supprime la branche d'attente. | Le jeton de tâche est lisible par l'agent (il est dans les données de l'exécution) : s'il donnait droit à un jeton d'écriture, un agent détourné pourrait pousser sur la branche principale. Ici, celui qui détient le jeton de tâche n'obtient rien : ni jeton, ni confiance. Un test le vérifie. |
| 72 | **La CI du client tourne sur la branche de l'agent sans réglage chez le client** : c'est notre GitHub App qui déplace la branche et ouvre la pull request, et GitHub lance les workflows pour les événements d'une App (pas pour ceux du jeton par défaut). | Brief §6.5 (« trouve la méthode documentée »). Aucune étape à ajouter à l'assistant d'installation. À vérifier avec le vrai GitHub. |
| 73 | **Chemins protégés** vérifiés deux fois par notre serveur : sur la liste annoncée avant la poussée (échec rapide), puis sur ce que GitHub montre réellement. Par défaut : `.github/**`, fichiers `.env`, migrations, dossiers `auth`, `payment(s)`, `billing`. Toujours protégés quoi qu'il arrive : nos fichiers de workflow, `.git`, `.buildswipe`. Un nom de fichier illisible est refusé. Plus de 200 fichiers : refusé. | Brief §6.5 et §6.10. La règle ne dépend pas de l'obéissance de l'agent. Le réglage par dépôt arrive à l'étape 8. |
| 74 | **La pull request est ouverte par notre serveur, en brouillon**, avec le gabarit fixe *Summary (non-technical) / Technical details / How to test / Watch out for*. Titre et message de commit viennent de la fiche confirmée ; le compte rendu de l'agent est un texte nettoyé, placé sous nos titres. | Brief §6.5. L'agent ne choisit ni le titre, ni la branche, ni la cible. |
| 75 | Le secret Claude utilisé est **toujours celui du Requester**, même quand un Admin appuie sur le bouton. | Brief §5.1 et §6.5. |
| 76 | **« Request a change »** relance le même workflow sur la même branche ; les mots de la personne sont une donnée de plus dans le fichier de tâche. Même pull request, nouvel aperçu, nouvelle notification. | Brief §4 point 7 et §6.5. |
| 77 | **Aperçu par demande** : démarré par notre serveur dès que la branche est en place ; pendant le démarrage, c'est la tâche du workflow qui « bat la mesure » (un appel toutes les 10 secondes). Plafond porté à **6 sandboxes actives par entreprise** ; quand il est atteint, l'aperçu prêt le moins récemment visité laisse sa place (« Restart preview » le relance). | Brief §4 (aucun processus long chez nous) et §6.6. |
| 78 | **Qui voit quoi** : un Requester voit et pilote ses demandes ; Validators et Admins voient toutes les demandes, le détail technique et les journaux d'aperçu ; un Admin peut agir sur toute demande. Tout le reste répond « introuvable ». | Brief §3 et §7. |
| 79 | **Limites** : 20 demandes par heure et par personne ; 40 appels à l'IA par heure et par personne (au-delà : fiche à la main) ; 30 lancements d'agent par heure et par entreprise. | Brief §7. |
| 80 | **Reportés** : les images jointes à une demande (étape 6, avec le stockage des vidéos) ; les états « Testing » et la QA filmée (étape 6) ; le réglage des chemins protégés par dépôt (étape 8). | Le stockage de fichiers n'est pas encore branché. |

## 1 septies. Choix techniques de l'étape 6

| # | Choix | Pourquoi |
|---|---|---|
| 81 | **L'agent de QA n'a qu'un seul outil : notre propre « pilote de navigateur »** (`src/features/qa/runner/driver.mjs`), un petit serveur d'outils écrit par nous, lancé sur la machine GitHub du client. Il sait ouvrir un critère, regarder la page, cliquer, remplir, attendre, lire un fichier téléchargé, puis donner son verdict. Tous les outils d'origine de Claude Code (terminal, lecture et écriture de fichiers, web, GitHub) sont refusés, et le mode `dontAsk` refuse tout ce qui n'est pas dans la liste. | Brief §6.7 (« la QA ne modifie jamais le code ») et §7 (les pages testées sont des données non fiables). Une page piégée peut au pire faire cliquer l'agent dans l'aperçu : il n'a ni terminal, ni accès au dépôt, ni accès au web. |
| 82 | **C'est le pilote, pas l'agent, qui tient les règles** : un enregistrement vidéo par critère, les étapes horodatées, deux essais au plus (le second seulement avec une raison écrite), le délai (15 minutes + 2 par critère, 45 au plus) après lequel les critères restants passent en `blocked`. | Brief §6.7. Une règle tenue par du code ne dépend pas de l'obéissance de l'agent. |
| 83 | **Le navigateur de test ne sort pas de l'aperçu.** Toute adresse d'un autre site est coupée ; si un clic y mène, le pilote revient en arrière et le dit à l'agent. Le lien d'entrée de l'aperçu sert une seule fois, puis c'est le cookie de la « porte » qui est réutilisé d'un critère à l'autre. | Brief §7. L'agent ne peut pas être envoyé ailleurs par la page testée. |
| 84 | **Le jeton de tâche n'arrive jamais jusqu'à l'agent de QA ni à ses outils.** Les envois vers notre serveur sont faits par une étape séparée du workflow (`finish.mjs`), après la fin de l'agent. | Même principe que la décision 71 : celui qui parle à la page testée ne détient rien. |
| 85 | **Les vidéos sont préparées sur la machine GitHub** : conversion en MP4 (H.264, lisible sur iPhone), passages sans action raccourcis, une image d'aperçu par vidéo. Puis chaque fichier part vers notre stockage par un lien d'envoi signé, valable pour ce seul fichier, et le dossier est supprimé de la machine. | Brief §6.7. Rien ne passe par nos fonctions Vercel (limite de taille et de durée). |
| 86 | **Stockage : Vercel Blob en mode privé**, derrière notre interface `StorageProvider`. Un fichier n'est lisible qu'avec un lien signé de quelques minutes, donné seulement à un membre qui a le droit de voir la demande. Les vidéos sont supprimées **par le stockage lui-même après 30 jours** ; les images jointes après 365 jours. | Brief §5 (Vercel Blob ou R2, URL signée courte), §6.7 (30 jours) et §7. Vercel Blob : gratuit sur Hobby, déjà dans le même compte, aucun nouveau service à créer. |
| 87 | **Le rapport de QA (verdicts, raisons, étapes) est gardé dans notre base**, pas comme fichier dans le stockage. Seules les vidéos et images d'aperçu vont dans le stockage. | Le brief dit « vers notre stockage » ; la base est le stockage qui permet de filtrer par entreprise et d'afficher les verdicts sans lien signé. Après 30 jours il reste le verdict écrit, sans la vidéo. |
| 88 | **Un « passed » sans vidéo retrouvée dans notre stockage est affiché « blocked »** (« The test left no recording… »). Le rapport est nettoyé (une ligne par raison, longueurs bornées) avant d'être gardé. | La vidéo est la preuve. On ne croit pas le rapport sur parole (il vient d'une machine chez le client). |
| 89 | **Seule la dernière exécution de QA d'une demande peut envoyer un rapport**, et la QA n'est affichée que pour le commit en cours. Un nouvel envoi de code rend l'ancienne QA invisible. | Un Validator ne doit jamais voir des tests qui portent sur un autre code que celui qu'il fusionne. |
| 90 | **Si la QA ne peut pas tourner** (machine en panne, navigateur non installé, délai du workflow), tous les critères passent en `blocked` avec la raison, la demande arrive quand même chez le Requester, et un bouton « Run the tests again » relance les tests sur le même commit. Limite : 40 lancements de QA par heure et par entreprise. | Une panne de test ne bloque jamais une demande ; la personne décide. |
| 91 | **« Request a fix »** renvoie l'agent de code sur la même branche avec les faits du rapport (critère, verdict, ce que le testeur a vu), présentés comme des données. Puis aperçu et QA à nouveau. | Brief §6.7. |
| 92 | **La QA ne se lance que si** le stockage est configuré, GitHub est branché, la fiche a des critères, et le dépôt n'a pas coupé la QA (`qa_enabled`). Sinon la demande passe directement de l'aperçu au Requester, comme à l'étape 5. Les colonnes `qa_enabled` et `qa_notes` existent ; leur écran de réglage arrive à l'étape 8. | Rien n'est bloqué tant que le fondateur n'a pas créé le stockage. |
| 93 | **Fichiers de workflow version 4** : un troisième fichier `buildswipe-qa.yml`, et dans le workflow de code une étape qui télécharge les images jointes. Les dépôts déjà connectés reçoivent la mise à jour par pull request, fusionnée par un humain. Délais fixes dans le fichier : 65 minutes pour la tâche, 50 pour l'agent ; le délai réel par critère est tenu par le pilote. | Règle du projet : un changement de workflow passe par une pull request chez le client. |
| 94 | **Images jointes à une demande** : 3 au plus, PNG, JPEG ou WebP, 5 Mo chacune, seulement tant que la fiche n'est pas confirmée. Le navigateur envoie l'image directement au stockage par un lien à usage unique ; notre serveur vérifie ensuite que le fichier existe et sa taille. L'agent de code les reçoit comme fichiers (`image-1.png`…) par des liens de 10 minutes créés au moment où sa tâche démarre, jamais écrits chez GitHub. | Brief §6.4. L'image ne traverse pas nos fonctions ; son nom d'origine n'est jamais utilisé comme nom de fichier. |
| 95 | **Les scripts de QA sont recopiés dans le fichier de workflow** (`sources.generated.ts`, produit par `node scripts/gen-qa-sources.mjs`) ; un test échoue si la copie n'est plus à jour. | Le dépôt du client n'a rien à installer de chez nous, et la machine GitHub ne télécharge aucun code depuis notre site. |

## 1 octies. Choix techniques de l'étape 7

| # | Choix | Pourquoi |
|---|---|---|
| 96 | **La carte montre ce que GitHub dit, lu par notre serveur** avec un jeton en lecture seule (`pull_requests`, `checks`, `statuses` en lecture) : état de la pull request, fichiers changés, lignes ajoutées et retirées, résultat de la CI du client, conflit ou non. Rien de ce qui est affiché ne vient de ce que l'agent ou son exécution raconte. Cette « photo » est gardée dans notre base (sans le contenu des fichiers) et refaite quand GitHub nous prévient d'un changement, ou toutes les 20 secondes tant que la CI tourne, sinon toutes les 2 minutes ; au plus 4 cartes relues à chaque regard sur le deck. | Brief §6.9 et §7 (le contenu du dépôt et les dires de l'agent sont des données non fiables). Pas de processus long : c'est l'écran, qui redemande toutes les 5 secondes, qui sert d'horloge. |
| 97 | **« What changes » est écrit par notre IA à partir du vrai diff**, une seule fois par commit, puis gardé. Le diff voyage comme donnée (bloc `<data>`, impossible à refermer depuis un fichier), nos consignes sont une constante. On envoie au plus 40 fichiers et 28 000 caractères de diff. Sans IA (clé absente, panne, limite de 60 résumés par heure et par entreprise), la carte affiche des faits comptés : nombre de fichiers, dossier principal, présence de tests. | Brief §6.9 (« à partir du diff réel, pas seulement de la description de l'agent ») et §7. Une carte n'attend jamais l'IA. |
| 98 | **Niveau de risque : des règles fixes, sans IA**, dans `src/features/deck/risk.ts`. **High** si le diff touche des chemins protégés, une migration de base, du code de connexion ou de paiement, si un test de QA a échoué, ou s'il dépasse 800 lignes. **Medium** pour : configuration, CI, fichiers de dépendances, plus de 300 lignes, plus de 15 fichiers, QA bloquée ou absente, CI du client en échec, liste de fichiers tronquée. « Aucun test dans le changement » est affiché mais ne monte pas le niveau à lui seul. Chaque niveau est affiché avec ses raisons, la plus grave d'abord. | Brief §6.9 (« règles déterministes »). Le même diff donne toujours la même réponse, et le Validator voit pourquoi. « Dépendances ajoutées » est lu sur les fichiers (package.json, etc.), pas sur ce que l'agent déclare. |
| 99 | **État de la CI du client** : on combine les « check runs » et les anciens « statuts » de GitHub. S'il n'y a ni l'un ni l'autre, la carte dit « No checks » et la fusion reste possible. Nos propres tâches (agent, QA) ne comptent pas comme CI du client. | Beaucoup de petits dépôts n'ont pas de CI : sans cette règle, leurs cartes seraient bloquées pour toujours (GitHub répond « pending » quand il n'y a aucun statut). |
| 100 | **La fusion est décidée par notre serveur, jamais par l'écran.** Au moment de fusionner, le serveur relit GitHub et refuse si : CI en échec ou en cours, conflit, test de QA `failed`, ou branche modifiée depuis les tests. Il fusionne en donnant à GitHub le commit exact qui a été testé : si la branche a bougé entre-temps, GitHub refuse lui-même. Méthode : « squash » par défaut (réglable par dépôt à l'étape 8). Le titre du commit vient de la fiche confirmée, le message est le nôtre (« Request #N in BuildSwipe. Merged by … ») : aucun texte de l'agent. Après fusion : branche supprimée, sandbox détruite, Requester prévenu, journal d'audit. | Brief §2, §6.9 et §7. Seul un Validator ou un Admin arrive à cette fonction (`deck.decide`, vérifié côté serveur). |
| 101 | **Un Admin peut aussi décider** (fusionner, refuser, demander des changements). | Brief §3 : l'Admin fait « tout », y compris « valider ». |
| 102 | **Une décision n'est jamais exécutée deux fois.** Chaque décision porte un identifiant créé sur le téléphone ; notre base garde une ligne par identifiant. Le même identifiant reçu deux fois reçoit la même réponse. Une décision coupée en plein milieu (fonction arrêtée) est terminée proprement au renvoi : le serveur regarde d'abord sur GitHub ce qui est déjà fait. La décision porte aussi le numéro de « tour » de la demande : une décision prise sur une ancienne version ne s'applique jamais à du code plus récent. | Brief §6.9 (« jamais perdue ni exécutée deux fois »). |
| 103 | **Trois réponses possibles du serveur à une décision** : faite ; refusée avec les raisons (la carte revient et les affiche) ; « déjà traitée » (un autre Validator a décidé, ou la pull request a été fusionnée ou fermée sur GitHub) : la carte disparaît avec le message « Already handled ». | Deux Validators peuvent avoir la même carte sous les yeux. |
| 104 | **Refus** : un motif rapide ou un texte est obligatoire (vérifié par le serveur). La pull request est fermée, la sandbox détruite, le Requester lit le motif sur sa demande. **La branche est gardée** sur GitHub. | Brief §6.9. Garder la branche permet de reprendre le travail plus tard ; la supprimer serait irréversible. |
| 105 | **Demande de changements par le Validator** : son texte devient une donnée de plus dans la tâche de l'agent, qui repart sur la même branche, **avec le secret Claude du Requester** comme toujours. Puis aperçu, QA, et le Requester renvoie au CTO : la même demande revient comme une nouvelle carte. Si trop d'exécutions ont déjà été lancées dans l'heure, la demande reste en « Changes requested » et le Requester appuie sur « Start the changes ». | Brief §6.9 et §5.1 (l'agent tourne sur l'abonnement du Requester, quel que soit celui qui appuie). |
| 106 | **La pull request sort du mode brouillon quand le Requester l'envoie au CTO** (et, si quelqu'un l'a remise en brouillon, juste avant la fusion). | GitHub refuse de fusionner un brouillon, et beaucoup de CI ne tournent pas sur les brouillons. GitHub ne propose cette opération que par son API GraphQL : c'est notre seul appel GraphQL. |
| 107 | **Si une personne fusionne ou ferme la pull request directement sur GitHub**, la demande le dit : « Merged on GitHub » ou « closed on GitHub », la carte disparaît, la sandbox est détruite, le Requester est prévenu. On l'apprend par le webhook, ou au prochain regard sur le deck si le webhook n'est pas arrivé. | La demande doit dire la vérité. Cette fusion vient forcément d'un humain ayant les droits sur le dépôt : notre agent ne détient aucun jeton capable de fusionner (décisions 70 à 72). C'est pourquoi la règle « seul un Validator fusionne » reste vraie pour tout ce que BuildSwipe fait lui-même. |
| 108 | **Deux nouveaux événements GitHub reçus** : `check_suite` et `status`, en plus de `pull_request`. Ils servent seulement à savoir qu'une carte doit être relue ; on n'en garde que des identifiants. Les permissions de l'App ne changent pas (elles étaient prévues dès l'étape 3). | Brief §6.8. Sans eux, une carte attendrait jusqu'à 20 secondes pour voir la CI passer au vert. |
| 109 | **Notifications** : « QA failed » remplace « Ready to review » quand un test filmé a échoué ; « Changes requested » est ajoutée pour le Requester quand le Validator demande des changements (le brief ne la cite pas, mais sans elle le Requester ne saurait pas que sa demande est repartie). Toujours une seule notification par changement d'état. | Brief §6.11. |
| 110 | **Le deck d'un espace ne montre plus que de vraies cartes.** Les cartes d'exemple restent sur la page publique `/sample` ; le bouton « Load demo data » arrive à l'étape 8. Les liens vers les vidéos de QA d'une carte ne sont demandés qu'à l'ouverture du lecteur (ils vivent quelques minutes). | Un Validator ne doit jamais confondre une carte d'exemple et une vraie. |

## 1 nonies. Choix techniques de l'étape 8

| # | Choix | Pourquoi |
|---|---|---|
| 111 | **Réglages par dépôt sur une page « Rules »**, ouverte depuis la page du dépôt, réservée aux Admins : chemins protégés, taille maximale, méthode de fusion, Validators autorisés, QA filmée oui ou non, notes pour le testeur. Le serveur revérifie le rôle et chaque valeur. | Brief §6.10. |
| 112 | **Chemins protégés** : un motif par ligne, préremplis avec nos valeurs par défaut. Trois chemins restent protégés quoi qu'on écrive (`.github/workflows/**`, `.git/**`, `.buildswipe/**`). | L'agent ne doit jamais pouvoir modifier ce qui le lance. |
| 113 | **Dossiers « détectés »** : la page lit sur GitHub la liste des dossiers du dépôt (les noms seulement, aucun fichier ouvert) et propose ceux dont le nom évoque la connexion, le paiement ou les migrations (`authentication`, `login`, `oauth`, `checkout`, `stripe`, `migrate`…) et qui ne sont pas encore protégés. L'Admin les ajoute d'un toucher. Rien n'est ajouté tout seul. | Brief §6.10 : « dossiers d'authentification et de paiement détectés ». Une proposition plutôt qu'un ajout automatique : c'est l'Admin qui connaît son dépôt. |
| 114 | **Taille maximale d'un changement : en lignes modifiées** (ajoutées + retirées), 2 000 par défaut, réglable de 50 à 20 000. Le nombre est compté par GitHub sur le commit, pas déclaré par l'exécution. Au-delà, rien n'est publié et le Requester lit pourquoi. La limite de 200 fichiers reste en plus. | Brief §6.10. Le nombre de lignes est ce qu'un relecteur ressent ; le compter chez GitHub évite de croire l'agent. |
| 115 | **Validators autorisés** : par défaut tous les Validators et Admins de l'espace. Si l'Admin choisit une liste, seules ces personnes voient les cartes de ce dépôt, sont prévenues et décident. La liste ne peut nommer que des membres qui ont déjà le droit de décider : elle restreint, elle ne donne jamais de droit. Elle s'applique aussi aux Admins (un Admin peut toujours se rajouter). | Brief §6.10. Une liste qui donnerait le droit de fusionner à un Requester contournerait les rôles. |
| 116 | **Journal d'audit** : page « Audit log » (depuis Settings), la plus récente d'abord, 50 lignes puis « Show older », heures en UTC. Lisible par les **Admins et les Validators**. Aucune route ne modifie ni ne supprime une ligne. | Brief §6.12. Le CTO est souvent Validator : il doit pouvoir lire qui a fusionné quoi. |
| 117 | **Export CSV** : un fichier avec six colonnes (date UTC, qui, e-mail, action, demande, détails), 20 000 lignes au plus. Les cellules qu'un tableur exécuterait comme une formule (`=`, `+`, `-`, `@`) sont neutralisées. | Brief §6.12. Un nom ou une adresse e-mail commençant par `=` ne doit pas devenir une formule chez celui qui ouvre le fichier. |
| 118 | **Le journal ne contient pas de texte libre** : seulement l'action, des numéros, des noms de dépôt, et pour un changement de réglages la liste des réglages modifiés (pas leur contenu). | Les notes et les demandes peuvent contenir des données du client ; le journal sort de l'application par l'export. |
| 119 | **La destruction de la sandbox après une fusion ou un refus est écrite au journal** (« Stopped a preview »). | Définition de « terminé » (§10) : le journal contient chaque étape. |
| 120 | **Mode démonstration** : le bouton « Load demo data » (Settings, Admin uniquement) ajoute au deck de l'espace les cinq cartes d'exemple avec leurs vraies vidéos de QA. Elles sont marquées « Sample ». Une décision sur une carte d'exemple reste sur l'appareil et ne touche aucun dépôt. « Reload » les fait revenir, « Remove demo data » les enlève pour tout le monde. | Brief §6.13. On ne crée pas de fausses demandes en base : rien à nettoyer, aucun risque de mélanger faux et vrai dans le journal ou sur GitHub. |
| 121 | **E-mail en complément, seulement si Resend est configuré** (`RESEND_API_KEY` et `EMAIL_FROM`). Mêmes règles que la notification push : pas d'e-mail si les notifications sont coupées, pendant les heures calmes, ni deux fois pour le même changement ; une rafale de cartes donne un seul e-mail. Texte brut, lien vers notre site uniquement. Un e-mail qui échoue ne bloque rien. | Brief §6.11 et §5. Le texte brut évite qu'un titre de demande devienne du code dans un e-mail. |
| 122 | **Les invitations restent envoyées par Clerk** (décision 20), pas par Resend. | Déjà en place et gratuit ; un second chemin d'envoi n'apporte rien au MVP. |
| 123 | **Une route peut renvoyer un fichier** (l'export CSV) au lieu de JSON, toujours à travers `route()` : mêmes contrôles (connexion, origine, garde des identifiants). | Garder une seule porte d'entrée pour toutes les routes. |

## 2. Faits vérifiés pour les étapes suivantes

### Action GitHub `anthropics/claude-code-action` **[lu]**

- Version à épingler : `@v1`. Entrées utiles : `prompt`, `claude_args`, `claude_code_oauth_token`, `anthropic_api_key`, `allowed_bots`, `github_token`.
- **Robots** : « on every event, the Claude Code GitHub Action rejects a bot actor unless you list it in `allowed_bots` ». Notre GitHub App devra y figurer. Effets de bord documentés : le mode automatique de permissions est désactivé (tout ce qui n'est pas autorisé est refusé) et « allowed bots are not checked for repository permissions ».
- **Outils** : pour une liste stricte, `--permission-mode acceptEdits` et `--allowedTools` précis (par ex. `Bash(npm test)`). Les règles larges (`Bash(*)`) sont ignorées en mode auto. `--max-turns` existe.
- **CI du client** : les commits poussés avec le `GITHUB_TOKEN` par défaut ne déclenchent pas la CI. Méthode documentée : un jeton d'application via `actions/create-github-app-token` passé dans `github_token`.
- **Sécurité** : ne passer que des identifiants dans les prompts (titres, descriptions et noms de branches sont contrôlables par un attaquant) ; `show_full_output` peut divulguer des secrets.
- **Identifiants** : `claude_code_oauth_token` = jeton d'abonnement d'un an généré par `claude setup-token` (Pro, Max, Ultra, Team, Enterprise). La doc ajoute : « For a secret shared across repositories, authenticate with an API key … since an OAuth token is tied to the subscription of the person who ran `claude setup-token`. »

### Règles d'Anthropic sur les identifiants **[lu]** (`code.claude.com/docs/en/legal-and-compliance`)

- Autorisé noir sur blanc : une personne qui met **son propre** jeton `setup-token` dans un secret GitHub pour l'action officielle.
- Interdit : « offer Claude.ai login », « route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users », « collect, store, or intermediate Claude.ai credentials ».
- **Non tranché par le texte** : un produit tiers qui *déclenche* des exécutions consommant l'abonnement d'un utilisateur, sans jamais voir le jeton. La page renvoie vers le service commercial pour ces questions. → **À faire confirmer par écrit avant tout client** (voir question dans le journal).

### GitHub **[lu]**

- `workflow_dispatch` : 25 entrées au plus, 65 535 caractères au total. L'API renvoie désormais l'identifiant de l'exécution (version d'API `2026-03-10`) : envoyer l'en-tête de version explicitement.

Relu sur `docs.github.com` le 7 décembre 2026 :

- **Création d'une App par « manifest »** : le navigateur envoie la description à `github.com/settings/apps/new` ; GitHub renvoie un code valable une heure ; `POST /app-manifests/{code}/conversions` rend `id`, `slug`, `client_id`, `client_secret`, `webhook_secret`, `pem`.
- **Retour d'installation** : « Bad actors can hit this URL with a spoofed `installation_id` » → décision 36. Le jeton d'utilisateur s'obtient par `POST github.com/login/oauth/access_token` et dure 8 heures ; `GET /user/installations` puis `/user/installations/{id}/repositories` listent ce que la personne **et** l'App voient toutes deux, avec `permissions.admin`.
- **Jeton d'application** : signature RS256, valable 10 minutes au plus, émetteur = *client ID* (recommandé). **Jeton d'installation** : 1 heure, limitable par `repository_ids` et `permissions`.
- **Webhooks** : en-tête `X-Hub-Signature-256` (HMAC-SHA-256 du corps brut), répondre en moins de 10 secondes, corps de 25 Mo au plus ; une relivraison garde le même `X-GitHub-Delivery`. Les événements `installation` arrivent sans abonnement.
- **Déclenchement** : le fichier de workflow doit être sur la branche par défaut ; il faut la permission Actions en écriture ; la réponse contient `workflow_run_id` et `html_url`.
- **Fichiers** : modifier un fichier sous `.github/workflows/` exige la permission « workflows ». **Fusion** d'une pull request : permission Contents en écriture.
- **CI** : les événements causés par le `GITHUB_TOKEN` par défaut ne lancent pas de workflow (sauf `workflow_dispatch` et `repository_dispatch`) ; utiliser un jeton d'installation d'App.
- **Secrets** : dépôt personnel → il faut être collaborateur ; dépôt d'organisation → accès en écriture. Noms en `[A-Z0-9_]`, pas de préfixe `GITHUB_`, pas de chiffre en premier. Un secret absent vaut une chaîne vide ; un secret ne s'utilise pas directement dans un `if:`. Les secrets d'organisation ne sont pas disponibles pour les dépôts privés sur l'offre gratuite.
- **GitHub Actions sur l'offre gratuite** : une enveloppe mensuelle de calcul est incluse pour les dépôts privés (relevé : 12 $ par mois). Ce qui se passe au-delà n'a pas été relu : à vérifier avant un usage intensif.
- **Non écrit dans la documentation** : la lecture d'un secret par un nom calculé (`secrets[inputs.claude_secret]`), sur laquelle repose notre workflow. La syntaxe d'index est documentée pour les contextes en général, pas cet usage précis. **À vérifier à la première vraie exécution** ; solution de repli notée dans `PLUS_TARD.md`.

Relu sur `code.claude.com/docs` le 7 décembre 2026 (action `anthropics/claude-code-action@v1`) :

- `allowed_bots` : liste séparée par des virgules, exemples avec le suffixe `[bot]`. Les exemples utilisent `actions/checkout@v6`. `id-token: write` ne sert qu'à l'authentification par l'App Claude officielle (non utilisée).
- `claude_args` accepte `--max-turns`, `--allowedTools`, `--model`, `--permission-mode`, `--json-schema` (résultat dans la sortie `structured_output`).
- `claude setup-token` : jeton d'un an, offres payantes uniquement. **Le préfixe du jeton n'est pas indiqué** : notre garde-fou reste volontairement large (`sk-ant-…`).
- Installation de Claude Code : `curl -fsSL https://claude.ai/install.sh | bash` (macOS, Linux) ; `irm https://claude.ai/install.ps1 | iex` (Windows).

### GitHub Actions et API Git **[lu]** (`docs.github.com`, 8 décembre 2026)

- « events triggered by the `GITHUB_TOKEN` will not create a new workflow run », sauf `workflow_dispatch` et `repository_dispatch`. Pour que les workflows tournent : jeton d'installation d'une GitHub App ou jeton personnel.
- La clé `permissions` se règle par tâche (`jobs.<id>.permissions`) et peut ajouter des droits ; tout ce qui n'est pas cité passe à « aucun ». `workflows` ne fait pas partie des permissions du `GITHUB_TOKEN`.
- Références : `POST /git/refs` (créer), `PATCH /git/refs/{ref}` avec `force: false` = avance rapide uniquement, `DELETE /git/refs/{ref}`.
- Comparaison `GET /compare/{base}...{head}` : au plus 300 fichiers listés ; champs `ahead_by`, `behind_by`, `files[].filename`, `previous_filename`.
- Exemples officiels : `actions/upload-artifact@v4`, `actions/download-artifact@v5`.

### GitHub : pull requests, CI et fusion **[lu]** (`docs.github.com`, 8 décembre 2026)

- **Fusion** `PUT /repos/{owner}/{repo}/pulls/{n}/merge` : paramètres `commit_title`, `commit_message`, `merge_method` (`merge`, `squash`, `rebase`) et `sha` (« SHA that pull request head must match to allow merge »). Réponses : 200 fusionnée ; 405 « if merge cannot be performed » ; 409 « if sha was provided and pull request head did not match » ; 403, 404, 422.
- **`mergeable`** d'une pull request vaut `true`, `false` ou `null` : `null` signifie que GitHub calcule encore, il faut redemander.
- **Fichiers d'une pull request** : 3 000 au plus, 100 par page ; champs `filename`, `status`, `additions`, `deletions`, `patch`.
- **Check runs d'un commit** : `status` parmi `queued`, `in_progress`, `completed`, `waiting`, `requested`, `pending` ; `conclusion` parmi `success`, `failure`, `neutral`, `cancelled`, `skipped`, `timed_out`, `action_required` ; `filter=latest` par défaut.
- **Statut combiné d'un commit** : « pending if there are no statuses or a context is pending » → il faut regarder `total_count` avant de croire « pending ».
- **Webhooks** : `check_suite` demande la permission Checks en lecture (une App reçoit `completed`) ; `status` demande « Commit statuses » en lecture ; `pull_request` `closed` : « If merged is false … closed with unmerged commits. If merged is true … merged ».
- **Sortir du brouillon** : seulement par GraphQL, `markPullRequestReadyForReview(input: {pullRequestId})` ; l'identifiant est le `node_id` de la pull request.
- **Non vérifié en vrai** (à contrôler avec le vrai compte) : que ce dernier appel GraphQL est accepté avec un jeton d'installation limité à `pull_requests: write` ; le comportement exact quand une règle de protection de branche interdit la fusion (attendu : 405, que nous affichons « GitHub refused the merge »).

### GitHub : liste des dossiers d'un dépôt **[lu]** (`docs.github.com`, 8 décembre 2026)

- `GET /repos/{owner}/{repo}/git/trees/{sha}?recursive=1` renvoie tous les dossiers (`type: "tree"`) et fichiers (`type: "blob"`) avec leur chemin. Limite : 100 000 entrées et 7 Mo ; au-delà, `truncated: true` et la liste est incomplète. Permission : `contents` en lecture.
- Nous ne lisons que les chemins des dossiers. Sur un très grand dépôt, la proposition de dossiers sensibles peut donc être incomplète.

### Resend **[code]** — site de documentation non lisible depuis les sessions ; faits lus dans le kit officiel `resend` 6.43.0 (8 décembre 2026)

- `new Resend(clé, { baseUrl })` ; `resend.emails.send({ from, to, subject, text }, { idempotencyKey, signal })` appelle `POST /emails` avec `Authorization: Bearer <clé>` et l'en-tête `Idempotency-Key`.
- La réponse est `{ data, error }` : une erreur de Resend ne lève pas d'exception, elle arrive dans `error`.
- L'adresse d'expédition doit appartenir à un domaine vérifié dans Resend (lu dans le fichier « readme » du kit).
- **Non vérifié** : la durée pendant laquelle Resend retient une clé d'idempotence, les limites de l'offre gratuite, l'envoi réel.

### Claude Code : permissions et action **[lu]** (`code.claude.com`, dépôt `anthropics/claude-code-action`, 8 décembre 2026)

- Règles `Bash(commande:*)` : le joker ne vaut qu'en fin de règle ; une commande composée est découpée et chaque partie doit être permise. La documentation précise que ces règles ne sont pas une frontière de sécurité.
- `Edit(/chemin/**)` : motif ancré au dossier de travail. Modes : `default`, `acceptEdits`, `plan`, `dontAsk`, `bypassPermissions`, `auto`.
- Action : « For a strict list of what Claude may run, use `--permission-mode acceptEdits` or `default` » ; l'action n'ouvre pas de pull request d'elle-même ; `show_full_output` est désactivé par défaut.

### API Anthropic **[lu]** (kit officiel `@anthropic-ai/sdk` 1.18, 8 décembre 2026)

- `client.messages.parse` avec `output_config.format` (schéma) : le schéma ne garantit ni longueurs ni nombres d'éléments, que notre code revérifie. Un refus se lit dans `stop_reason`.

### E2B **[code]** — site de documentation non lisible depuis les sessions ; faits lus dans le kit officiel `e2b` 2.67.1 (8 décembre 2026)

- Création : `Sandbox.create(gabarit, options)` ; cycle de vie `onTimeout: "pause"` avec reprise automatique à la première visite ; `connect()` réveille une sandbox en pause ; le délai ne se rallonge que si le nouveau est plus long ; `Sandbox.kill(id)`.
- Commandes : `commands.run(commande, { user, envs, timeoutMs, background })` ; fichiers : `files.write(chemin, texte, { user })`.
- Réseau : adresse publique `https://<port>-<identifiant>.e2b.app` ; **pas de réglage port par port** (seulement `exposeLocalhostPorts`, `allowPublicTraffic` et un jeton de trafic) → notre « porte » et la fermeture du port de l'application par une règle de pare-feu dans la sandbox (décision 59).
- Gabarits : constructeur `Template()` (`fromUbuntuImage`, `aptInstall`, `runCmd`, `setUser`) et `Template.build(...)`.
- Offre Hobby : une sandbox vit 1 heure au plus d'affilée (commentaire du kit).
- **Non vérifié** (rien n'a tourné sur E2B) : que la règle de pare-feu est permise dans une sandbox ; l'effet exact de `exposeLocalhostPorts: false` ; la forme réelle de l'adresse ; la construction du gabarit ; prix, quotas et régions ; la formulation de l'interdiction d'usage commercial sur Hobby. Repli si le pare-feu est refusé : `PLUS_TARD.md`.

Relu dans le dépôt de l'action `anthropics/claude-code-action` (8 décembre 2026) :

- `--json-schema '…'` s'écrit dans le bloc `claude_args` ; la sortie `structured_output` est un texte JSON, vide si l'action n'a rien fait. La documentation demande de passer ces valeurs aux scripts par `env:`, jamais dans le texte d'une commande.
- `--allowedTools` et `--disallowedTools` : listes séparées par des virgules.
- Avec un `prompt`, tout ce qu'aucune règle n'autorise est refusé.
- Rien n'est écrit sur la lecture de fichiers hors du dossier de travail : la consigne est donc déposée **dans** le dossier du dépôt (`.buildswipe/context.json`).

### Vercel Blob **[code]** — documentation Vercel non lisible depuis les sessions ; faits lus dans le kit officiel `@vercel/blob` 2.9.0 (8 décembre 2026)

- Accès `private` : un fichier n'est lisible qu'avec le jeton du magasin ou un lien signé.
- Liens signés en deux temps : `issueSignedToken({ pathname, operations, validUntil, … })` demande une délégation courte à l'API Blob, puis `presignUrl(délégation, { operation: "put" | "get", pathname, … })` signe le lien d'un fichier. Pour un envoi : types de contenu permis, taille maximale, `allowOverwrite`, et `ttlDays` (1 à 730) pour la suppression automatique.
- L'envoi est un simple `PUT` avec les en-têtes `x-api-version` (13 pour ce kit), `x-vercel-blob-store-id`, `x-vercel-blob-access`, `x-content-type`.
- Le kit lit l'adresse de l'API dans `VERCEL_BLOB_API_URL` (utilisé par nos tests) et le jeton dans `BLOB_READ_WRITE_TOKEN`.
- **Non vérifié** (rien n'a tourné sur un vrai magasin Blob, et la documentation n'a pas pu être lue) : comment on crée un magasin **privé** dans le tableau de bord ; que l'envoi direct depuis un navigateur est accepté (règles CORS) ; que la lecture partielle (`Range`, nécessaire pour avancer dans une vidéo sur iPhone) fonctionne avec un lien signé ; les limites exactes de l'offre Hobby ; la région du magasin.

### Claude Code et serveurs d'outils (MCP) **[lu]** (`code.claude.com`, dépôt `anthropics/claude-code-action`, 8 décembre 2026)

- `--mcp-config <fichier>` s'écrit dans `claude_args` ; les outils d'un serveur s'appellent `mcp__<serveur>__<outil>` et s'autorisent en bloc par `mcp__<serveur>__*`.
- Mode `dontAsk` : tout ce qui n'est pas explicitement autorisé est refusé sans question.
- L'image `ubuntu-latest` des machines GitHub (Ubuntu 24.04) fournit Node 22 mais pas `ffmpeg` : le workflow l'installe.
- **Non vérifié** : une vraie exécution du workflow de QA (installation de Chromium et de `ffmpeg`, refus effectif des outils d'origine).

### Clerk **[lu]** (7 décembre 2026)

- Instance Development : 100 utilisateurs, 100 e-mails par mois (50 destinataires par jour la première semaine), session de 7 jours non réglable, badge « Secured by Clerk » non retirable en gratuit. Instance Production : domaine à soi obligatoire.
- Offre gratuite « Organizations » : jusqu'à 20 membres par organisation ; rôles personnalisés = option à 100 $/mois. Non utilisée (décision 17).
- Données hébergées aux États-Unis, sans choix de région.
- Variables : `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`.

### Neon **[lu]** (7 décembre 2026)

- Offre Free : 100 projets, 100 heures de calcul par projet et par mois, 1 Go par projet, mise en veille après 5 minutes sans activité (première requête plus lente au réveil). Région Francfort disponible (`aws-eu-central-1`).
- L'intégration « Neon-Managed » avec Vercel crée `DATABASE_URL` (pooled) et `DATABASE_URL_UNPOOLED` dans le projet Vercel.

### Vercel **[lu]** (7 décembre 2026)

- Hobby : fonction de 300 s au plus, tâche planifiée une fois par jour au plus, Blob 1 Go. Un dépôt privé d'un compte personnel se déploie sur Hobby. La production est publique, les aperçus de branche sont protégés par défaut.
- La branche de production est la branche par défaut du dépôt : **chaque envoi sur cette branche met le site à jour.**
- Variables fournies par Vercel : `VERCEL=1` et `VERCEL_PROJECT_PRODUCTION_URL` (domaine de production, sans `https://`), disponibles à la construction et à l'exécution. La page ne dit pas si elles sont activées par défaut : on pose donc aussi `APP_URL` à la main.
- **Non vérifié** : la formulation exacte de l'interdiction d'usage commercial sur Hobby.

## 3. Où sont stockées les données (pour le dossier loi 09-08)

| Service | Données | Lieu | Vérification |
|---|---|---|---|
| Vercel | Application, journaux | Fonctions : Francfort (`fra1`) ; réseau mondial | [lu] + constaté en ligne |
| Neon | Base : espaces, membres (nom, e-mail), rôles, invitations, appareils abonnés aux notifications, journal d'audit, dépôts connectés (nom, identifiants GitHub), **nom** du secret Claude de chaque personne, configuration d'aperçu de chaque dépôt, **valeurs de test chiffrées**, fin des journaux du dernier aperçu (secrets masqués), **texte des demandes, fiches, réponses aux questions, demandes de changement, compte rendu de l'agent**, **rapport de QA (verdicts, raisons, étapes), nom des images jointes**, **pour chaque carte : liste des fichiers changés (noms et nombres de lignes, pas le contenu), résumé de la carte, décision du Validator avec son motif** | Francfort (`aws-eu-central-1`), à choisir à la création | [lu] |
| Clerk | Comptes : e-mail, nom, mot de passe ou connexion sociale | **États-Unis, pas d'option Europe** | [lu] |
| Services de notification (Google, Apple, Mozilla, Microsoft) | Titre, texte et lien de chaque notification, chiffrés de bout en bout jusqu'à l'appareil | Mondial, selon le navigateur de chaque utilisateur | [code] |
| GitHub | Code, exécutions, secrets (dont le jeton Claude de chaque Requester, que nous ne voyons jamais) ; pendant un test de QA, les vidéos existent quelques minutes sur la machine GitHub avant d'être envoyées puis supprimées | États-Unis | [lu] |
| Anthropic (API, notre clé) | Texte de la demande, fiche en cours, réponses aux questions, nom du dépôt. **Depuis l'étape 7 : des extraits du diff de la pull request** (au plus 40 fichiers et 28 000 caractères), pour écrire le résumé de la carte. | Routage mondial, pas d'option Europe | [lu] |
| E2B | Code du dépôt, valeurs de test et base de test, le temps de l'aperçu (détruit après 7 jours au plus) | États-Unis par défaut ; Europe (Belgique) sur l'offre Pro, via le support | [résumé], non vérifié |
| Vercel Blob (magasin privé) | Vidéos des tests de QA et leur image d'aperçu (30 jours), images jointes aux demandes (365 jours). Ces fichiers peuvent montrer des données de test de l'application du client. | Région choisie à la création du magasin ; à relever lors de la création (viser Francfort) | [code], non vérifié en vrai |
| Resend (option, seulement si la clé est posée) | Pour chaque notification envoyée aussi par e-mail : adresse e-mail du destinataire, titre de la notification (qui contient le titre de la demande), lien vers notre site | Envoi possible depuis l'Irlande ; données de compte aux États-Unis | [résumé], non vérifié |

Plusieurs services sont hors du Maroc et hors d'Europe : le transfert de données personnelles à l'étranger est un sujet de la loi 09-08 à traiter avec un juriste avant le premier client. Cette liste est un inventaire, pas un avis juridique.

## 4. Permissions de la GitHub App

La liste demandée à GitHub est dans `src/features/github/manifest.ts` ; un test échoue si elle diffère de ce tableau. Pour chaque opération, notre serveur demande en plus un jeton limité **au dépôt concerné** et **aux seules permissions de l'opération** (colonne de droite).

| Permission | Niveau | Pourquoi | Utilisée par |
|---|---|---|---|
| `metadata` | read | Obligatoire pour toute GitHub App : nom du dépôt, branche par défaut, public ou privé. | Toutes les opérations |
| `contents` | write | Lire l'état de la branche par défaut et nos fichiers de workflow ; créer la branche de mise en place ; pour chaque demande, comparer le commit de l'agent, placer la branche `buildswipe/req-…` dessus et supprimer la branche d'attente ; **fusionner quand le Validator le décide** (GitHub exige cette permission pour fusionner) et supprimer la branche fusionnée. | Liste de contrôle (lecture) ; « Propose setup » (écriture) ; publication d'une demande (écriture, jeton qui reste sur notre serveur) ; fusion décidée par un Validator (écriture) |
| `pull_requests` | write | Ouvrir la pull request de mise en place, puis celle de chaque demande (en brouillon) et mettre à jour sa description ; lire leur état et leurs fichiers pour la carte ; les sortir du brouillon ; les fermer lors d'un refus. | « Propose setup » ; publication d'une demande ; carte (lecture) ; « Send to CTO », fusion et refus (écriture) |
| `actions` | write | Lancer nos deux workflows et lire comment une exécution s'est terminée. | « Run a test » ; étapes 5 et 6 |
| `workflows` | write | Ajouter ou mettre à jour nos deux fichiers sous `.github/workflows/` dans la pull request de mise en place : GitHub refuse toute modification de workflow sans elle. | « Propose setup » uniquement. Le jeton qui place la branche d'une demande ne l'a **pas**. |
| `checks` | read | Lire le résultat de la CI du client pour l'afficher sur la carte et bloquer la fusion si elle échoue. | Lecture d'une carte, et relecture juste avant une fusion |
| `statuses` | read | Même but, pour les CI qui publient des « statuts » plutôt que des « checks ». | Lecture d'une carte, et relecture juste avant une fusion |

Événements reçus : `workflow_run` (fin d'une exécution), `pull_request` (pull request fusionnée, fermée ou modifiée sur GitHub), `check_suite` et `status` (la CI du client a fini ou changé d'état : la carte est relue). Les événements `installation` (App désinstallée, dépôt retiré) arrivent d'office.

**Volontairement non demandées** : `secrets` (décision 43), `administration` (réglages du dépôt et règles de protection : nous ne lisons que « branche protégée : oui ou non »), `members`, `issues`, et toute permission de compte. L'autorisation donnée par l'Admin (« Connect GitHub ») ne sert qu'à lister ses dépôts ; son jeton est jeté aussitôt.
