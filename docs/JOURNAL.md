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
