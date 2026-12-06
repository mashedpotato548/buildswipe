# Décisions

Chaque choix fait sans vous demander est noté ici, avec sa raison. Les faits tirés des documentations portent leur niveau de vérification :

- **[lu]** = page officielle lue directement le 6 décembre 2026 ;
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
| 15 | Région Vercel : Francfort (`fra1`) dans `vercel.json` **[résumé]**. | Au plus près du Maroc. |
| 16 | Nom affiché : « Atlas » (nom de code), à un seul endroit (`src/i18n/messages/en.ts`). | Changement en une ligne. |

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

### E2B **[résumé] / [code]** — documentation non lisible depuis cette session

- Durée maximale d'une sandbox : 1 h (offre Hobby), 24 h (Pro) ; pause et reprise disponibles ; URL publique par port ; option pour exiger un jeton d'accès sur l'URL. **Tout ceci est à relire sur le site officiel avant l'étape 4.**

## 3. Où sont stockées les données (pour le dossier loi 09-08)

| Service | Données | Lieu | Vérification |
|---|---|---|---|
| Vercel | Application, journaux | Fonctions : Francfort (`fra1`) ; réseau mondial | [résumé] |
| Neon | Base de données | Francfort (`aws-eu-central-1`), à choisir à la création | [résumé] |
| Clerk | Comptes, e-mails, organisations | **États-Unis, pas d'option Europe** | [résumé] |
| GitHub | Code, exécutions, secrets | États-Unis | [lu] |
| Anthropic (API) | Texte des demandes et des diffs envoyés à l'IA | Routage mondial, pas d'option Europe | [lu] |
| E2B | Code du dépôt et valeurs de test, le temps de l'aperçu | États-Unis par défaut ; Europe (Belgique) sur l'offre Pro, via le support | [résumé] |
| Vercel Blob | Vidéos de QA | À vérifier à l'étape 6 | non vérifié |
| Resend (option) | E-mails envoyés | Envoi possible depuis l'Irlande ; données de compte aux États-Unis | [résumé] |

Plusieurs services sont hors du Maroc et hors d'Europe : le transfert de données personnelles à l'étranger est un sujet de la loi 09-08 à traiter avec un juriste avant le premier client. Cette liste est un inventaire, pas un avis juridique.

## 4. Permissions de la GitHub App

À remplir à l'étape 3, une ligne par permission, avec sa justification.
