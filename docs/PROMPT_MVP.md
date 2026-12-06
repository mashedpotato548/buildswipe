# Prompt de lancement — MVP « Atlas » (nom de code, à changer)

> Mode d'emploi : crée un dossier vide, ouvre Claude Code dedans, dépose ce fichier dans le dossier et écris : « Lis PROMPT_MVP.md en entier et exécute-le. »

---

## 1. Qui je suis et comment travailler avec moi

Je suis le fondateur du produit. **Je ne sais pas coder et je ne lirai pas le code.** Tu es mon équipe technique complète : architecte, développeur, designer d'interface, testeur, responsable sécurité.

Règles de collaboration :

- Écris-moi en **français simple**, sans jargon non expliqué. Le produit, lui, est entièrement en anglais (voir 2).
- Quand j'ai quelque chose à faire moi-même (créer un compte, copier une clé, cliquer dans GitHub), donne-moi les étapes **clic par clic**, une à la fois, et attends ma confirmation.
- Ne me demande jamais de modifier un fichier à la main. C'est toi qui écris, lances, testes et corriges.
- Ne dis jamais « c'est fait » sans l'avoir vérifié toi-même (tests lancés, page ouverte, résultat observé). Si quelque chose n'est pas vérifié, dis-le clairement.
- Pose-moi des questions seulement quand la réponse change ce que tu construis. Sinon, choisis l'option la plus simple et note ta décision dans `docs/DECISIONS.md`.
- **Avant d'utiliser une bibliothèque, une API ou un service externe, lis sa documentation officielle actuelle sur le web.** Ne te fie pas à ta mémoire pour les noms de paquets, versions, paramètres, limites, prix ou identifiants de modèles.

## 2. Le produit

**Problème.** Dans les entreprises, les commerciaux et les product owners ont des idées de fonctionnalités, mais tout passe par des développeurs débordés. Le CTO, lui, veut garder le contrôle de ce qui entre dans le code.

**Solution.** Une application web où :

1. un **Requester** (commercial, product owner, non technique) décrit une fonctionnalité en langage courant ;
2. un **agent de code IA** la développe dans le dépôt GitHub de l'entreprise et ouvre une pull request ;
3. l'application lance la version modifiée dans une **sandbox** : le Requester essaie la fonctionnalité via un lien d'aperçu ;
4. un **agent de QA** teste chaque critère d'acceptation dans un vrai navigateur et **filme chaque test** ;
5. le **Validator** (CTO ou lead dev) reçoit une **carte** avec le résumé, le risque, les vidéos de QA, et **valide ou refuse d'un swipe**, depuis son téléphone ou son ordinateur.

Clients visés : CTO d'entreprises marocaines. **Tout le produit est en anglais** : interface, e-mails, notifications, textes générés par l'IA, descriptions de pull requests, messages d'erreur. Structure prête pour le français et l'arabe (droite à gauche) plus tard.

**Promesse de confiance, non négociable :** l'agent ne fusionne jamais rien lui-même. Seul un humain ayant le rôle Validator déclenche une fusion.

## 3. Rôles

| Rôle | Peut faire |
|---|---|
| Admin | Tout : connecter GitHub, configurer l'aperçu, inviter, régler les dépôts, valider |
| Validator (CTO) | Voir le deck, fusionner, refuser, demander des changements |
| Requester | Créer des demandes, essayer l'aperçu, voir la QA, demander des ajustements, envoyer au Validator |

Toutes les permissions sont vérifiées **côté serveur**, jamais seulement dans l'interface.

## 4. Parcours complet à livrer

1. L'Admin crée son espace entreprise et invite ses collègues par e-mail avec un rôle.
2. L'Admin connecte GitHub et configure l'aperçu d'un dépôt grâce à un assistant (voir 6.2 et 6.3).
3. Chaque Requester relie son abonnement Claude (voir 5.1).
4. Le Requester écrit sa demande et choisit le dépôt.
5. L'application transforme la demande en **fiche claire** : titre, objectif, critères d'acceptation testables, hors périmètre. Si la demande est floue, elle pose au maximum 3 questions. Le Requester corrige puis confirme.
6. L'agent code, puis l'aperçu démarre, puis la QA filmée tourne. Le Requester voit un état simple : "Preparing", "Building", "Starting preview", "Testing", "Ready to review", "Failed" (avec une explication compréhensible).
7. Quand c'est prêt, le Requester voit un résumé **non technique**, le bouton "Open preview", les vidéos de QA, et deux boutons : "Request a change" (texte libre, relance l'agent sur la même branche, puis aperçu et QA à nouveau) et "Send to CTO".
8. Le Validator reçoit une notification push et une carte dans son **deck**, puis décide.
9. Le Requester est prévenu du résultat, avec le motif en cas de refus.

## 5. Architecture imposée

Trois principes :

- **L'agent de code et l'agent de QA tournent dans GitHub Actions, dans le dépôt du client**, via l'action officielle `anthropics/claude-code-action` (lis sa doc et sa page sécurité avant d'écrire les workflows). Les identifiants Claude restent dans les secrets GitHub du dépôt.
- **Nous gérons des sandboxes uniquement pour faire tourner l'application du client** (aperçu et cible de la QA). **Aucun identifiant Claude n'entre jamais dans une sandbox ni sur nos serveurs.**
- Notre application orchestre : elle déclenche, écoute les webhooks, démarre et met en pause les sandboxes, affiche, et fusionne sur décision humaine.

Stack :

- **Application** : Next.js (App Router) + TypeScript strict + Tailwind + shadcn/ui, redessinés selon 5.2.
- **Base de données** : PostgreSQL hébergé (Neon) + Drizzle ORM, avec migrations versionnées.
- **Authentification et organisations** : Clerk (organisations, invitations, rôles). Si un point bloque, propose-moi une alternative avant de changer.
- **Hébergement** : Vercel. Pas de processus long côté serveur : tout est piloté par webhooks et par des tâches courtes ; l'interface se rafraîchit par interrogation périodique (toutes les 5 secondes sur les écrans de suivi).
- **Sandboxes** : E2B (micro-VM isolées, URL publique par port, pause et reprise). Si tu constates dans la doc une limite bloquante, compare avec Daytona et propose-moi le changement avant de le faire.
- **Stockage des vidéos** : Vercel Blob ou Cloudflare R2, accès par URL signée à durée courte.
- **GitHub** : une **GitHub App** à nous (webhooks, lecture des PR, déclenchement de workflows, téléchargement d'artefacts, fusion). Permissions minimales, justifiées une par une dans `docs/DECISIONS.md`.
- **IA dans notre application** (fiche de demande, résumé de carte) : API Anthropic avec notre propre clé, modèle rapide et économique, identifiant dans une variable d'environnement.
- **Notifications push** : Web Push standard (service worker + clés VAPID), sans service tiers payant.
- **E-mails** : Resend, seulement si la clé est configurée.
- **Animations et gestes** : la bibliothèque Motion (ex-Framer Motion).
- **Régions** : quand un service le permet, choisis une région européenne (Francfort ou Paris), au plus près du Maroc. Note dans `docs/DECISIONS.md` où chaque service stocke les données ; cette liste servira au dossier de conformité (loi 09-08).

Points d'attention à vérifier dans la doc avant d'écrire les workflows :

- En mode automatique (entrée `prompt`), l'action refuse les déclenchements par un robot sauf s'il est listé dans `allowed_bots`. Notre GitHub App est un robot.
- Avec un prompt en texte libre, Claude n'a accès ni au shell ni à l'API GitHub tant que les outils ne sont pas autorisés explicitement. Autorise le strict nécessaire.
- Les commits poussés avec le `GITHUB_TOKEN` par défaut ne déclenchent pas la CI du client. Trouve la méthode documentée pour que les tests du client tournent sur la branche de l'agent, et ajoute l'étape correspondante à l'assistant d'installation.
- Les entrées d'un `workflow_dispatch` ont une taille limitée et apparaissent dans les journaux. Fais récupérer la fiche par le workflow auprès de notre API avec un jeton signé à courte durée, lié à une seule demande.

### 5.1 Identifiants Claude : abonnement d'abord, API ensuite

**Phase de test interne (maintenant).** Chaque Requester code avec **son propre abonnement Claude** (Pro, Max, Ultra, Team ou Enterprise).

Contrainte à respecter absolument : les règles d'Anthropic interdisent à une application tierce de proposer la connexion Claude.ai, de collecter ou stocker des jetons d'abonnement, ou de faire transiter des requêtes par les identifiants d'abonnement de ses utilisateurs. Lis la page « Legal and compliance » de la doc Claude Code avant de coder cette partie. Donc :

- Notre application ne voit, ne reçoit et ne stocke **jamais** de jeton d'abonnement. Aucun champ « collez votre jeton ici ».
- Chaque Requester génère son jeton lui-même avec `claude setup-token` (flux officiel d'Anthropic), puis l'enregistre **directement dans les secrets GitHub Actions du dépôt**, sous un nom propre à la personne, par exemple `CLAUDE_TOKEN_SARA`.
- Notre application enregistre seulement le **nom du secret** associé à chaque Requester, jamais sa valeur. Les deux workflows (code et QA) utilisent le secret du Requester à l'origine de la demande, y compris pour les ajustements demandés par le Validator.
- L'écran "Connect Claude" est un **guide pas à pas** (installer Claude Code, lancer `claude setup-token`, ajouter le secret dans GitHub, saisir le nom du secret), suivi d'un bouton "Run a test" qui lance une exécution à blanc et affiche vert ou rouge.
- Si le secret manque ou a expiré, la demande échoue avec un message clair et un lien vers ce guide.

**Phase commerciale (plus tard).** Bascule vers une clé API. Prévois-la dès maintenant : un réglage par organisation `credential_mode = subscription | api_key`. En mode `api_key`, les workflows utilisent un secret unique `ANTHROPIC_API_KEY` appartenant au client. Passer d'un mode à l'autre ne doit demander aucune réécriture.

### 5.2 Design et fluidité (priorité absolue, au même niveau que la sécurité)

Le produit doit être **extrêmement épuré**. Si un élément n'aide pas à décider, il n'existe pas. Références d'esprit : la sobriété d'un outil de travail haut de gamme, pas d'un site marketing. Interdits : dégradés, halos lumineux, glassmorphism, illustrations, mascottes, émojis dans l'interface, fonds sombres « néon », violet, typographies tendance des sites générés par IA.

**Pas de couleur de marque.** L'identité vient de la typographie, de l'espace et du mouvement. La couleur ne sert qu'à porter un sens.

Jetons de design, à définir une fois et à ne jamais contourner :

| Jeton | Clair (par défaut) | Sombre (automatique, selon le système) | Usage |
|---|---|---|---|
| `bg` | `#FAFAF9` | `#0C0A09` | fond |
| `surface` | `#FFFFFF` | `#171514` | cartes, panneaux |
| `line` | `#E7E5E4` | `#292524` | bordures fines, séparateurs |
| `text` | `#0C0A09` | `#FAFAF9` | texte principal, bouton principal |
| `muted` | `#78716C` | `#A8A29E` | texte secondaire |
| `positive` | `#15803D` | `#4ADE80` | fusion, test réussi, risque faible |
| `negative` | `#B91C1C` | `#F87171` | refus, test échoué, risque élevé |
| `caution` | `#A16207` | `#FACC15` | test bloqué, risque moyen |

- Le bouton principal est noir sur clair (blanc sur sombre). Les trois couleurs de sens n'apparaissent jamais en aplat décoratif.
- Contrastes vérifiés au niveau AA, avec un test automatisé.
- **Typographie** : Instrument Sans pour tout le texte, JetBrains Mono pour les noms de fichiers, chiffres de diff et identifiants. Quatre tailles (13, 15, 20, 28 px), deux graisses (400, 600). Chiffres tabulaires.
- **Formes** : un seul rayon d'angle (12 px), bordures de 1 px, grille d'espacement de 8 px. Aucune ombre, sauf une ombre douce unique sur la carte en cours de glissement. Icônes Lucide au trait de 1,5.
- **Mise en page** : une action principale par écran, beaucoup d'espace vide, phrases courtes. Sur la carte : pas plus de sept informations visibles sans déplier.

Fluidité du swipe (web app ; les applications natives viendront plus tard) :

- La carte suit le doigt sans aucun retard ; rotation légère proportionnelle au déplacement ; la carte suivante est visible dessous et monte doucement.
- Animations à ressort ; déclenchement selon la distance **et** la vitesse du geste ; si le geste est trop court, la carte revient en place naturellement.
- N'anime que `transform` et `opacity`. Aucun recalcul de mise en page pendant le geste. Objectif : 60 images par seconde sur un téléphone Android de milieu de gamme.
- Un indice discret apparaît pendant le geste ("Merge", "Reject", "Request changes"), avec une intensité proportionnelle au déplacement.
- Empêche les conflits avec le défilement de la page et le geste « retour » du navigateur (`touch-action`, zones de bord).
- Mise à jour optimiste : la carte part immédiatement, le réseau suit ; en cas d'échec, la carte revient avec une explication.
- Vibration courte à la validation quand le navigateur le permet. Respect de « réduire les animations ».
- Deck affiché en moins d'1 seconde sur 4G ; squelettes de chargement plutôt que des indicateurs tournants.

Avant de construire les autres écrans, montre-moi le deck et une page `/design` qui affiche tous les jetons et composants, en clair et en sombre. Je valide le rendu, puis tu l'appliques partout.

## 6. Fonctionnalités du MVP, en détail

### 6.1 Espace entreprise
Création d'espace, invitations par e-mail, trois rôles, changement de rôle, retrait d'un membre.

### 6.2 Assistant de connexion GitHub
Pour chaque dépôt, une liste de contrôle avec état en direct (vert/rouge) et instructions clic par clic destinées au CTO pour chaque étape rouge :
1. notre GitHub App est installée sur le dépôt ;
2. les fichiers de workflow sont présents : bouton "Propose setup" qui ouvre une pull request ajoutant `.github/workflows/atlas-build.yml` et `.github/workflows/atlas-qa.yml` ;
3. au moins un Requester a un secret Claude valide (5.1), vérifié par "Run a test" ;
4. l'aperçu est configuré et démarre (6.3) ;
5. tout autre prérequis découvert dans la doc.

### 6.3 Configuration de l'aperçu (sandbox)
Objectif : savoir faire tourner l'application du dépôt dans une sandbox, sans intervention technique du Requester.

- **Agent de configuration** : bouton "Set up preview". Il lance un workflow Claude Code (avec le secret Claude de l'Admin) qui analyse le dépôt et produit une configuration JSON stockée chez nous : environnement d'exécution, commande d'installation, de build, de démarrage, port, services nécessaires (PostgreSQL, Redis…), commande de données de test, liste des variables d'environnement avec, pour chacune, « générée automatiquement », « valeur de test à fournir » ou « fonctionnalité désactivée ».
- **Formulaire de revue** pour le CTO : il relit la configuration, saisit les valeurs de test manquantes (chiffrées au repos, jamais réaffichées), puis clique "Test preview".
- **Test** : la sandbox démarre la branche par défaut ; journaux en direct, état sain ou non. En cas d'échec : bouton "Ask the agent to fix" qui relance l'agent de configuration avec les journaux.
- **Gabarit de sandbox** : construis un gabarit E2B contenant Node (versions LTS), Python, PostgreSQL, Redis et Git. Les services s'exécutent dans la sandbox.
- **Avertissement affiché au CTO, non masquable** : "Use test values only. Never production secrets or production data."
- **Périmètre** : applications web (Node, Next.js, React, Vue, Python web, PHP). Si le dépôt ne s'y prête pas (application mobile, microservices nombreux, dépendance à une infrastructure privée), l'assistant le dit clairement ; les demandes restent possibles, sans aperçu ni QA.

### 6.4 Création de demande
Champ texte libre, choix du dépôt, pièces jointes images facultatives. Génération de la fiche (titre, objectif, **critères d'acceptation observables dans un navigateur**, hors périmètre), questions de clarification (3 maximum), modification manuelle, confirmation.

### 6.5 Exécution de l'agent de code
À la confirmation : nom de branche `atlas/req-<id>-<slug>`, déclenchement de `atlas-build.yml`. Le workflow doit :
- s'authentifier avec le secret Claude du Requester (5.1) ;
- créer la branche depuis la branche par défaut ;
- lancer Claude Code avec la fiche et ces consignes : changement **minimal et ciblé**, respecter les conventions du dépôt et son `CLAUDE.md` s'il existe, lancer les tests et le lint existants, ajouter des tests pour le nouveau comportement, ne jamais toucher aux chemins protégés (6.10), ne pas ajouter de dépendance sans le justifier ;
- ouvrir une pull request en brouillon dont la description suit un gabarit fixe : *Summary (non-technical) / Technical details / How to test / Watch out for* ;
- avoir un délai maximal (30 minutes), un plafond de tours et un groupe de concurrence par demande.

Mode ajustement : même workflow, même branche, avec le retour du Requester ou du Validator comme consigne supplémentaire.

### 6.6 Aperçu par demande
- Dès que l'agent a poussé, notre serveur démarre une sandbox sur le dernier commit de la branche, avec la configuration de 6.3.
- L'URL d'aperçu est **difficile à deviner et protégée** : jamais indexée, accès réservé aux membres de l'espace (jeton signé) ; partage externe hors périmètre.
- La sandbox se met en **pause après 15 minutes** sans visite et reprend à l'ouverture, avec un écran d'attente sobre "Waking up preview…". Elle est détruite à la fusion, au refus, ou après 7 jours.
- À chaque nouveau commit (ajustement), l'aperçu redémarre sur le nouveau commit.
- Onglet "Logs" pour le CTO (installation, démarrage, chaque service).

### 6.7 QA automatisée filmée
- Dès que l'aperçu est sain, notre serveur déclenche `atlas-qa.yml` avec l'identifiant de la demande ; le workflow récupère l'URL d'aperçu et la fiche via notre API (jeton signé à courte durée).
- Claude Code, avec le secret du Requester, teste **chaque critère d'acceptation** dans un navigateur headless (Playwright avec Chromium sur le runner GitHub), sur l'URL d'aperçu. **Une vidéo par critère**, avec les étapes horodatées.
- Chaque critère se termine par `passed`, `failed` ou `blocked`, avec une raison d'une ligne pour `failed` et `blocked`. Une seule nouvelle tentative, et seulement pour un échec instable (chargement, réseau).
- Délai maximal : 15 minutes plus 2 minutes par critère, plafonné à 45 minutes. À l'expiration, les critères restants passent en `blocked`.
- Les vidéos et le rapport JSON sont envoyés vers notre stockage par URL d'envoi signée, puis supprimés du runner. Conservation : 30 jours.
- **Lecteur QA** (Requester et Validator) : onglets par critère (échecs en premier), barre de progression colorée par résultat, lecture et pause au toucher, avance et retour par critère, plein écran. Fluide sur téléphone.
- La QA ne modifie jamais le code. Si un critère échoue, le Requester voit "Request a fix", qui relance l'agent de code en mode ajustement avec le rapport de QA, puis aperçu et QA à nouveau.

### 6.8 Suivi par webhooks et machine à états
Écoute au minimum : exécutions de workflow, pull requests, résultats de checks. Chaque événement met à jour l'état de la demande via **une machine à états unique, écrite et testée** :
`draft → spec_ready → building → preview_starting → qa_running → ready_for_requester → awaiting_validator → merged | rejected | changes_requested | failed`.
Les événements sont traités de façon idempotente (un même événement reçu deux fois ne change rien).

### 6.9 Le deck du Validator (cœur du produit, à soigner en priorité)
Une carte à la fois, pensée d'abord pour le téléphone. Applique strictement 5.2.

Contenu d'une carte :
- titre, Requester, dépôt, ancienneté ;
- "What changes" : 3 puces maximum, générées par notre IA **à partir du diff réel**, pas seulement de la description de l'agent ;
- **QA** : score (par exemple 5/5) coloré selon le résultat, qui ouvre le lecteur ;
- **niveau de risque** Low / Medium / High avec les raisons, calculé par des **règles déterministes** : chemins protégés touchés, migrations de base, authentification, paiement, configuration, CI, taille du diff, dépendances ajoutées, absence de tests, QA échouée ou bloquée ;
- état des checks GitHub, nombre de fichiers, lignes ajoutées et retirées ;
- boutons "Open preview" et "View on GitHub" ; un volet dépliable liste les fichiers modifiés.

Gestes :
- **swipe à droite = fusionner** (squash par défaut). Impossible si les checks sont rouges ou en cours, s'il y a un conflit, ou si un critère de QA est `failed` : la carte résiste, revient et explique pourquoi. Un critère `blocked` ne bloque pas mais monte le risque ;
- **swipe à gauche = refuser** : motif obligatoire (choix rapides + texte libre), la pull request est fermée, la sandbox détruite, le Requester prévenu ;
- **swipe vers le haut = demander des changements** : texte libre, relance l'agent en mode ajustement ;
- **bouton "Later"** : la carte revient après 30 minutes ou dès qu'elle change ;
- **annulation pendant 5 secondes** après chaque décision : rien d'irréversible n'est envoyé à GitHub avant la fin du délai. Une décision n'est jamais perdue ni exécutée deux fois ;
- au clavier : flèche droite, flèche gauche, flèche haut, `L` pour "Later", `Z` pour annuler ;
- chaque geste a un bouton équivalent (accessibilité) ;
- écran vide : "All caught up".

Application installable (PWA) avec icône, pour Android et iPhone.

### 6.10 Réglages par dépôt
Chemins protégés (motifs glob, préremplis : `.github/**`, fichiers d'environnement, migrations, dossiers d'authentification et de paiement détectés), taille maximale de diff, méthode de fusion, liste des Validators autorisés, QA activée ou non.

### 6.11 Notifications
- **Push** (Web Push) :
  - Validator : "New card: <titre>" ;
  - Requester : "Ready to review", "QA failed", "Merged", "Rejected" ;
  - toucher la notification ouvre directement la carte ou la demande ;
  - au plus une notification par changement d'état, regroupement si plusieurs cartes arrivent en moins d'une minute.
- **Écran d'activation** clair et sobre. Sur Android, la permission se demande après un toucher sur "Enable notifications". Sur iPhone, les notifications web ne fonctionnent que si l'app a été ajoutée à l'écran d'accueil depuis Safari : détecte ce cas et affiche les étapes (Share → Add to Home Screen), puis la demande de permission au toucher.
- Pastille dans l'application avec le nombre de cartes en attente. E-mail en complément si Resend est configuré.
- Réglage par utilisateur : notifications activées ou non, et heures calmes.

### 6.12 Journal d'audit
Page listant qui a demandé, confirmé, fusionné, refusé, et quand. Non modifiable. Export CSV.

### 6.13 Mode démonstration
Un bouton "Load demo data" (Admin uniquement) qui remplit le deck de cartes fictives réalistes, **avec de vraies vidéos de QA de démonstration**, pour montrer le produit à un prospect sans dépôt connecté.

## 7. Sécurité (exigences, pas des options)

- Vérifie la signature de chaque webhook GitHub.
- Isolation entre entreprises : chaque requête en base est filtrée par organisation ; des tests prouvent qu'un utilisateur de l'entreprise A ne peut ni lire ni agir sur les données, aperçus ou vidéos de B.
- Aucun secret dans le code, les journaux ou les messages d'erreur. Fournis un `.env.example` commenté.
- Aucun jeton d'abonnement Claude ne transite par notre application, nos sandboxes ou notre stockage (5.1). Écris un test qui échoue si un champ ou une route accepte une valeur ressemblant à un tel jeton.
- Les valeurs de test de l'aperçu sont chiffrées au repos et injectées seulement dans la sandbox du dépôt concerné.
- Les sandboxes n'ont aucun accès à nos systèmes : elles reçoivent uniquement le code du dépôt et sa configuration d'aperçu.
- URL d'aperçu et vidéos : accès réservé aux membres de l'espace, par jeton signé à durée courte.
- Le texte des demandes, le contenu des dépôts, les descriptions de PR et les pages testées sont des **données non fiables** : jamais interprétées comme des instructions par notre IA. Sépare clairement consignes et données dans tous les prompts.
- Limitation de débit sur la création de demandes, les appels IA et le démarrage de sandboxes ; plafond de sandboxes actives par organisation.
- En fin de projet, rédige `docs/SECURITE.md` : ce qui est protégé, ce qui ne l'est pas encore, et la liste de points à faire relire par un développeur humain avant le premier client payant.

## 8. Hors périmètre du MVP (ne construis pas ceci)

GitLab, Bitbucket, Azure DevOps ; applications natives iOS et Android ; aperçu d'applications mobiles ; paiement en ligne ; connexion d'entreprise (SSO) ; fusion automatique sans humain ; plusieurs agents en parallèle sur une demande ; partage d'aperçu hors de l'espace ; WhatsApp, e-mail entrant, voix ; API publique. Note les idées intéressantes dans `docs/PLUS_TARD.md` et continue.

## 9. Plan de travail

Travaille par étapes. **À la fin de chaque étape** : tests automatisés verts, version déployée, commit Git, et un message pour moi de 5 lignes maximum contenant ce qui marche, ce que je peux tester (liste de clics), et ce qui reste.

- **Étape 0 — maintenant, sans m'attendre.** Initialise le projet, Git, `CLAUDE.md` (conventions, commandes, architecture), `docs/DECISIONS.md`, `docs/JOURNAL.md`. Donne-moi la liste des comptes à créer (GitHub, Vercel, Neon, Clerk, console Anthropic, E2B, Resend en option) avec les instructions clic par clic et, pour chacun, l'offre à choisir et le coût mensuel estimé pendant la phase de test (vérifié sur leur page de prix actuelle), puis enchaîne sur l'étape 1 pendant que je les crée.
- **Étape 1 — design et deck avec de fausses cartes.** Jetons, page `/design` (clair et sombre), swipe, boutons, clavier, annulation, écran vide, lecteur QA avec des vidéos factices, PWA. Je dois pouvoir l'essayer sur mon téléphone le premier jour. Tests de bout en bout des gestes avec Playwright. **Tu n'avances pas à l'étape 2 tant que je n'ai pas validé le rendu et la fluidité.**
- **Étape 2 — comptes, espaces, rôles, invitations, notifications push.**
- **Étape 3 — GitHub App, assistant de connexion, "Connect Claude".** Crée aussi un **dépôt de démonstration** : petite application Next.js avec base PostgreSQL, connexion par e-mail factice, tests et données de test. Il sert à tous les essais.
- **Étape 4 — configuration de l'aperçu et sandbox** sur le dépôt de démonstration.
- **Étape 5 — demande, fiche, agent de code jusqu'à la pull request, aperçu par demande.**
- **Étape 6 — QA filmée et lecteur.**
- **Étape 7 — vraies cartes, calcul du risque, fusion, refus, ajustements.**
- **Étape 8 — journal d'audit, réglages, mode démo, `docs/SECURITE.md`.**

Tiens `docs/JOURNAL.md` à jour à chaque session : si la conversation est interrompue, tu dois pouvoir reprendre en relisant `CLAUDE.md` et ce journal.

## 10. Définition de « terminé »

Le MVP est terminé quand, sur le dépôt de démonstration et en production, je peux faire ceci sans aide, depuis mon téléphone :

1. me connecter comme Requester, avec mon abonnement Claude relié selon 5.1, et écrire "Add a button to export the list as CSV" ;
2. confirmer la fiche proposée ;
3. suivre l'avancement, ouvrir l'aperçu et cliquer moi-même sur le nouveau bouton ;
4. regarder les vidéos de QA de chaque critère ;
5. envoyer au CTO ;
6. recevoir, comme Validator, une notification push, ouvrir la carte, regarder la QA, swiper à droite ;
7. constater que la pull request est fusionnée sur GitHub, que la sandbox est détruite et que le journal d'audit contient chaque étape.

Et aussi : refuser une autre demande d'un swipe à gauche avec un motif ; demander un ajustement sur une troisième ; vérifier qu'une demande dont un critère de QA échoue ne peut pas être fusionnée d'un swipe.

## 11. Ta première réponse

1. Reformule le produit en 5 lignes pour que je vérifie que tu as compris.
2. Signale tout point de ce document qui te semble risqué, contradictoire ou infaisable tel quel, avec ta proposition.
3. Pose tes questions bloquantes (5 maximum).
4. Donne-moi la liste des comptes à créer.
5. Commence l'étape 0 puis l'étape 1 sans attendre mes réponses, sauf si une question bloque vraiment le deck.
