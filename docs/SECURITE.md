# Sécurité de BuildSwipe

État au 8 décembre 2026, fin de l'étape 8. Ce document dit **ce qui est protégé**, **ce qui ne l'est pas encore**, et **ce qu'un développeur humain doit relire** avant le premier client payant.

À lire avec `docs/DECISIONS.md` (§3 : où sont les données ; §4 : permissions GitHub).

**Limite importante.** Tout ce qui est écrit « prouvé par un test » a été vérifié ici contre des **doublures** (faux GitHub, fausse API Anthropic, sandbox locale, faux stockage), pas contre les vrais services. Les vrais comptes n'existent pas encore. La liste de ce qui reste à vérifier avec eux est à la fin (§4), et dans `docs/JOURNAL.md`.

---

## 1. Ce qui est protégé

### 1.1 Aucun jeton d'abonnement Claude ne passe chez nous

- Le Requester crée son jeton avec `claude setup-token` et le colle **directement dans les secrets GitHub Actions du dépôt**. Notre application n'a aucun champ pour le recevoir. Elle ne garde que le **nom** du secret (`CLAUDE_TOKEN_…`).
- Toutes les routes passent par `route()` ou `runRoute()`, qui refusent toute valeur ressemblant à un identifiant Claude, où qu'elle soit dans le corps de la requête (réponse `422 credentialRejected`), **avant** de vérifier qui appelle.
- Notre GitHub App ne demande pas la permission `secrets` : même avec une faille chez nous, elle ne peut pas lire ni écrire un secret du dépôt.
- Aucun jeton GitHub n'est donné aux exécutions (les « runs ») : le job de l'agent n'a pas d'accès en écriture au dépôt.
- *Prouvé par* : `tests/unit/claude-credentials.test.ts`, `tests/unit/route-guards.test.ts` (toute route doit être construite avec `route()`), `tests/e2e/security.spec.ts` (« every route that accepts input refuses a value shaped like a Claude token » : toutes les routes qui acceptent une saisie, deux formes de charge, connecté ou non).

### 1.2 Isolation entre entreprises

- Les données d'un espace ne sont accessibles qu'avec un `Scope`, obtenu seulement si la personne connectée est membre de cet espace. Chaque requête en base filtre par `orgId`.
- Un non-membre reçoit **404**, jamais 403 : on ne révèle pas qu'un espace existe.
- Vaut pour les pages, les routes, les aperçus, les vidéos de QA, les images jointes, les cartes, les décisions, le journal d'audit, l'export CSV, les réglages de dépôt et le mode démo.
- *Prouvé par* : `tests/e2e/security.spec.ts` (« isolation between companies »), `tests/unit/server/tenant-isolation.test.ts`, et dans chaque fichier de `tests/unit/server/` un essai par l'Admin d'une autre entreprise.

### 1.3 Permissions vérifiées sur le serveur

- Trois rôles (Admin, Validator, Requester), définis dans `src/features/access/roles.ts`. L'interface cache ce qui serait refusé, mais c'est le serveur qui décide (`requirePermission`), dans les pages comme dans les routes.
- **Seul un humain ayant le droit de décider fusionne.** Une seule fonction fusionne (`decideCard`). Elle revérifie le rôle, la liste des Validators autorisés du dépôt, relit GitHub juste avant, réapplique les règles de fusion (CI rouge ou en cours, conflit, branche qui a bougé, test de QA échoué) et envoie la fusion avec l'identifiant du commit testé.
- Une décision porte un identifiant créé sur l'appareil : elle est exécutée une seule fois, et jamais sur une version plus récente de la demande.
- Un espace garde toujours au moins un Admin.
- *Prouvé par* : `tests/unit/server/cards.test.ts`, `tests/unit/server/settings.test.ts`, `tests/unit/server/team.test.ts`, `tests/unit/access.test.ts`, `tests/e2e/security.spec.ts` (« permissions are decided by the server »), `tests/e2e/cards.spec.ts`.

### 1.4 Webhooks GitHub

- Signature vérifiée sur le corps brut (HMAC SHA-256, comparaison à temps constant) **avant** toute lecture du contenu.
- Chaque livraison est traitée une seule fois (identifiant de livraison enregistré).
- On ne garde que des identifiants et des numéros, jamais de texte libre venu d'un webhook.
- *Prouvé par* : `tests/unit/server/github.test.ts`, `tests/unit/server/http.test.ts`, `tests/e2e/github.spec.ts`.

### 1.5 GitHub : le moins de droits possible

- Chaque jeton d'installation est demandé pour **un seul dépôt** et **les seules permissions de l'opération**. Aucun jeton GitHub n'est stocké ni écrit dans un journal.
- Un dépôt n'est connecté que depuis la liste que GitHub a renvoyée pour l'Admin connecté (valable 15 minutes). Un identifiant trouvé dans une adresse n'est jamais cru.
- Permissions de l'App : tableau justifié dans `docs/DECISIONS.md` §4 ; un test échoue si le code s'en écarte. Ni `secrets`, ni `administration`.
- L'agent ne pousse jamais lui-même sur la branche de la demande : il pousse sur une branche d'attente ; notre serveur relit le commit **sur GitHub**, refuse les chemins protégés et les changements trop gros, puis déplace la branche (avance rapide uniquement).
- *Prouvé par* : `tests/unit/github-pure.test.ts` (permissions de l'App), `tests/unit/server/github.test.ts`, `tests/unit/server/requests.test.ts`.

### 1.6 Sandboxes d'aperçu

- Une sandbox reçoit uniquement le code du dépôt et sa configuration d'aperçu. Elle ne reçoit aucun secret de notre application, aucun jeton GitHub, aucun accès à notre base.
- Les **valeurs de test** sont chiffrées au repos (AES-256-GCM, clé dérivée de `APP_SECRET`, liée au dépôt). Elles ne sont jamais renvoyées au navigateur, et déchiffrées seulement pour écrire le fichier d'environnement de la sandbox de **ce** dépôt.
- Les journaux d'aperçu passent par un nettoyage qui masque les valeurs de test et les secrets générés avant d'être stockés ou donnés à un agent.
- Un aperçu ne s'ouvre que par un lien signé valable 60 secondes, donné à un membre de l'espace ; le port de l'application reste fermé vers l'extérieur (si la fermeture échoue, l'aperçu échoue).
- Plafond de 6 sandboxes actives par espace ; une sandbox est détruite après une fusion ou un refus, et après 7 jours au plus.
- *Prouvé par* : `tests/unit/server/preview.test.ts`, `tests/unit/preview-pure.test.ts`, `tests/e2e/preview.spec.ts`.

### 1.7 Vidéos de QA et images jointes

- Stockage **privé**. Chaque fichier est servi par un lien signé de courte durée, demandé par un membre de l'espace. Les noms de fichiers sont construits à partir d'identifiants uniquement.
- Un test « réussi » sans vidéo retrouvée dans notre stockage est enregistré comme « bloqué » : un run ne peut pas déclarer un succès sans preuve.
- Le jeton d'exécution n'arrive jamais jusqu'à l'agent de QA ni à son pilote de navigateur. L'agent de QA n'a que nos outils de navigateur, limités à l'adresse de l'aperçu.
- *Prouvé par* : `tests/unit/server/requests.test.ts`, `tests/unit/server/storage.test.ts`, `tests/unit/qa-pure.test.ts`, `tests/unit/qa-runner.test.ts`, `tests/e2e/requests.spec.ts`.

### 1.8 Données non fiables et IA

- Le texte des demandes, le contenu des dépôts, les descriptions de pull request et les pages testées sont traités comme des **données**. Dans chaque prompt, les consignes sont des constantes du code, et les données sont dans un bloc `<data>` séparé (le caractère `<` y est neutralisé).
- La réponse d'une IA n'est jamais exécutée : elle est lue par un analyseur strict (`parseSpec`, `parsePreviewConfig`, `readSummary`, `qaReportSchema`) avant d'être stockée.
- Rien de ce qu'une IA écrit ne décide d'une fusion : le risque et l'état de la CI sont des règles fixes ; le titre et le message d'une fusion viennent de la fiche confirmée par un humain.
- L'agent de configuration d'aperçu n'a que des outils de lecture. L'agent de code n'a pas d'accès en écriture au dépôt.
- *Prouvé par* : `tests/unit/requests-pure.test.ts`, `tests/unit/cards-pure.test.ts`, `tests/unit/preview-pure.test.ts`, `tests/unit/github-pure.test.ts` (fichiers de workflow), `tests/unit/server/preview-agent.test.ts`.

### 1.9 Limitation de débit

Compteurs en base (par personne ou par espace, selon le cas) : création d'espaces, invitations, connexion GitHub, tests Claude, démarrages de sandbox, analyses d'aperçu, entrées dans un aperçu, création de demandes, appels à notre IA, lancements de l'agent, lancements de QA, résumés de cartes, images jointes. Liste et valeurs : `src/server/rate-limit.ts`.

### 1.10 Secrets et journaux

- Les variables d'environnement sont lues à un seul endroit (`src/server/env.ts`). `.env.example` les liste, commentées, sans valeur.
- Les erreurs envoyées au navigateur sont des **codes** (`src/server/errors.ts`), jamais un message technique. Les journaux du serveur ne contiennent ni corps de requête ni valeur d'environnement.
- Un seul secret maître (`APP_SECRET`) ; une clé différente en est dérivée pour chaque usage (chiffrement, liens signés, jetons d'exécution).
- Les raccourcis de test (connexion de test, faux GitHub, sandbox locale, faux stockage, fausses notifications) sont **ignorés dès que l'application tourne sur Vercel**.
- *Prouvé par* : `tests/unit/server/http.test.ts`, `tests/unit/server/storage.test.ts`, `tests/unit/preview-pure.test.ts`, `tests/unit/route-guards.test.ts`.

### 1.11 Navigateur

- Toute route qui change quelque chose refuse une requête venue d'un autre site (vérification de l'origine).
- En-têtes : `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`.
- L'export CSV du journal d'audit neutralise les cellules qu'un tableur exécuterait comme une formule.

### 1.12 Journal d'audit

- Chaque action importante y est écrite (qui, quoi, quand). Aucune route ne modifie ni ne supprime une ligne.
- Il ne contient pas de texte libre venu d'une demande ou d'un dépôt.
- Lisible par les Admins et les Validators de l'espace ; export CSV avec le même droit.
- *Prouvé par* : `tests/unit/server/settings.test.ts`, `tests/unit/settings-audit-pure.test.ts`, `tests/e2e/rules-audit-demo.spec.ts`.

---

## 2. Ce qui n'est pas encore protégé

Dit sans détour. Rien ici n'empêche un essai avec le dépôt de démonstration ; tout est à traiter avant un client payant.

1. **Rien n'a tourné contre les vrais services.** GitHub, Clerk, Neon, E2B, Vercel Blob, l'API Anthropic et les notifications réelles n'ont pas été essayés : seulement leurs doublures. Un écart entre une doublure et le vrai service peut cacher une faille.
2. **Clerk est en mode « Development ».** Ce mode n'est pas fait pour de vrais clients (limites, bandeau, clés de test). Il faut une instance « Production » et un nom de domaine à nous.
3. **Pas de politique de sécurité du contenu (CSP) sur les pages.** Elle n'existe que pour le service worker. Une CSP stricte limiterait les dégâts d'une injection de script.
4. **Le code et les données de test des clients partent chez des tiers hors d'Europe** : Anthropic (texte des demandes, extraits de diff), E2B (code, valeurs de test), GitHub, Clerk. Voir `docs/DECISIONS.md` §3. C'est un sujet de la loi 09-08 à voir avec un juriste.
5. **Les valeurs de test d'un aperçu sont visibles par le code du dépôt** qui tourne dans la sandbox, donc aussi par ce que l'agent écrit. C'est voulu (l'application en a besoin), mais il ne faut **jamais** y mettre un vrai mot de passe ou une vraie clé de production. L'écran le dit ; rien ne l'empêche techniquement.
6. **La sandbox a accès à Internet.** Du code malveillant dans un dépôt pourrait envoyer ailleurs ce que contient la sandbox (le code du dépôt et ses valeurs de test). Elle ne contient rien à nous.
7. **Rotation d'`APP_SECRET` non prévue.** Le changer rend illisibles les valeurs de test déjà chiffrées et invalide les liens en cours. Il n'y a pas de procédure de migration.
8. **Pas de suppression de compte ni d'espace dans l'interface**, et pas d'export des données d'une personne. Les durées de conservation existent seulement pour les fichiers (30 et 365 jours) et les sandboxes (7 jours).
9. **Limitation de débit simple** (fenêtres fixes, en base). Elle freine un abus, elle n'arrête pas une attaque par saturation ; il n'y a pas de pare-feu applicatif ni de protection contre les robots à l'inscription au-delà de ce que fait Clerk.
10. **Pas de surveillance ni d'alerte.** Aucune alerte en cas d'erreurs en série, de webhooks refusés ou de coûts anormaux (sandboxes, IA). Les journaux sont ceux de Vercel, sans conservation longue.
11. **Pas de sauvegarde testée.** La base est chez Neon avec sa propre sauvegarde ; aucune restauration n'a été essayée.
12. **Le jeton d'exécution est lisible par le job de l'agent de code.** C'est connu et encadré (un seul job, 30 minutes, aucune route ne renvoie de secret avec lui, rien de ce qu'il dit sur le code n'est cru), mais un agent détourné peut déclarer de fausses choses sur sa propre exécution, par exemple faire échouer sa demande.
13. **Une CI de dépôt qui exécute le code d'une branche avec des secrets** reste sous la responsabilité du client : nos branches déclenchent sa CI comme n'importe quelle branche.
14. **Les dépendances ne sont pas surveillées automatiquement** (pas d'alerte de faille, pas de mise à jour automatique).
15. **Le mode démo** montre des cartes d'exemple dans le deck d'un espace. Elles sont marquées « Sample » et une décision sur elles ne touche aucun dépôt, mais elles apparaissent à côté de vraies cartes s'il y en a.

---

## 3. À faire relire par un développeur humain avant le premier client payant

Par ordre de priorité. Chaque point dit où regarder.

1. **La chaîne de fusion** : `src/server/services/cards.ts` (`decideCard`, `merge`), `src/features/deck/merge-rules.ts`. Question : existe-t-il un chemin où une fusion part sans décision d'un humain autorisé, ou sur un autre commit que celui testé ?
2. **La publication d'une demande** : `src/server/services/requests.ts` (`markPushed`, `publishChanges`), `src/features/requests/protected.ts`. Question : l'agent peut-il faire arriver sur la branche un fichier protégé, un fichier de workflow, ou un commit non vérifié ?
3. **Les fichiers de workflow installés chez le client** : `src/features/github/workflows.ts`. Question : un texte de demande, un nom de branche ou un contenu de dépôt peut-il devenir une commande dans le shell du run (injection) ? Les permissions de chaque job sont-elles minimales ?
4. **L'isolation entre entreprises** : `src/server/tenant.ts`, et chaque service de `src/server/services/`. Vérifier qu'aucune requête n'oublie le filtre `orgId` (les tests couvrent les routes connues ; une relecture couvre les oublis).
5. **Le garde contre les identifiants Claude** : `src/lib/security/claude-credentials.ts`. Vérifier les formats reconnus contre les formats actuels d'Anthropic, et qu'aucune entrée n'y échappe (fichiers envoyés, paramètres d'adresse).
6. **La cryptographie** : `src/server/crypto.ts`, `src/server/secrets.ts`. Dérivation des clés, liens signés, comparaison à temps constant, durée de vie des jetons.
7. **La porte des aperçus** : `src/features/preview/gate-source.ts`, `src/server/services/previews.ts`. Question : peut-on atteindre l'application d'un aperçu sans être membre de l'espace ? Le port est-il vraiment fermé sur E2B ?
8. **Les webhooks** : `src/server/github/webhook.ts`, `src/server/services/github-webhooks.ts`. Rejeu, ordre d'arrivée, événements forgés avec une signature valide d'un autre dépôt de la même App.
9. **Les prompts** : `src/features/requests/spec-prompt.ts`, `src/features/deck/summary.ts`, `src/features/preview/`, `src/features/qa/`. Essayer des injections réelles (texte de demande, fichier du dépôt, page testée) contre les vrais modèles.
10. **Le pilote de QA** : `src/features/qa/runner/driver.mjs`. Navigation hors de l'aperçu, téléchargements, durée, taille des vidéos.
11. **La session et Clerk** : `src/server/auth/`, `src/proxy.ts`. Passage en instance Production, durée des sessions, e-mail vérifié, et vérifier que la connexion de test est réellement inactive en production.
12. **Les en-têtes et la CSP** : `next.config.ts`. Ajouter une CSP, vérifier HSTS sur le domaine final.
13. **Un test d'intrusion** par quelqu'un d'extérieur, sur un environnement de préproduction avec de vrais comptes.
14. **Le dossier juridique** : loi 09-08 (déclaration à la CNDP, transferts hors du Maroc), conditions d'utilisation, et **les conditions d'Anthropic sur l'usage d'un abonnement Claude par une application tierce** (voir `docs/DECISIONS.md` §2, « Règles d'Anthropic sur les identifiants ») à faire confirmer par écrit avant de vendre.

---

## 4. À vérifier avec les vrais comptes (avant toute démonstration à un prospect)

- Le webhook GitHub réel arrive, sa signature est acceptée, une signature fausse est refusée.
- Un jeton d'installation limité à un dépôt et à une permission se comporte comme dans la doublure (refus hors périmètre).
- La fusion avec identifiant de commit est refusée par GitHub si la branche a bougé ; une règle de protection de branche bloque bien la fusion et la carte l'explique.
- Sur E2B : le port de l'application est fermé de l'extérieur ; la sandbox est détruite après fusion ou refus.
- Sur Vercel Blob : le magasin est privé ; un lien expiré est refusé.
- Sur Vercel : les raccourcis de test sont inactifs (le cookie de connexion de test est ignoré ; le faux GitHub, la sandbox locale et le faux stockage ne peuvent pas être activés).
- Notifications réelles sur Android et sur iPhone (application ajoutée à l'écran d'accueil).
- Le secret Claude d'un Requester n'apparaît dans aucun journal d'exécution GitHub.
