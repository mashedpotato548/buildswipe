# Comptes à créer

Prix relevés le 6 décembre 2026, puis relus sur les sites officiels de Vercel, Neon et Clerk le 7 décembre 2026. E2B et Resend restent connus par résumés seulement : vérifiez le prix affiché au moment de créer le compte, et dites-moi s'il diffère.

Les noms exacts des boutons peuvent avoir changé : si un écran ne ressemble pas à ce qui est écrit, envoyez-moi une capture.

**Règle : ne collez jamais une clé secrète dans notre discussion.** Les clés se copient directement du site qui les donne vers Vercel.

## Vue d'ensemble

| Service | À quoi il sert | Offre à choisir | Coût pendant le test | Nécessaire à partir de |
|---|---|---|---|---|
| GitHub | Le code, les agents | Free | 0 $ | déjà fait |
| Vercel | Mettre l'application en ligne | Hobby, puis Pro avant toute démonstration commerciale | 0 $, puis 20 $/mois | **maintenant** |
| Neon | Base de données | Free | 0 $ | étape 2 |
| Clerk | Connexion (qui est qui) | Free, instance « Development » | 0 $ | étape 2 |
| Anthropic Console | L'IA de notre application (fiche, résumé) | Paiement à l'usage | 5 $ de crédit minimum, quelques centimes par mois | étape 5 |
| E2B | Les aperçus (sandboxes) | Hobby | 0 $ (100 $ de crédit offert une fois) | étape 4 |
| Vercel Blob | Ranger les vidéos des tests et les images jointes | Compris dans Vercel Hobby (1 Go) | 0 $ | étape 6 |
| Resend (option) | E-mails | Free | 0 $ | étape 2, facultatif |
| Abonnement Claude | Faire coder l'agent (un par Requester) | Pro ou plus | celui que vous avez déjà | étape 3 |

**Total pour démarrer : 0 $.** Puis environ 25 $ le premier mois où l'on passe Vercel en Pro et où l'on achète le crédit Anthropic.

Points d'attention :

- **Vercel Hobby** interdit l'usage commercial. Convenable pour vos essais personnels ; à passer en Pro (20 $/mois) avant de montrer le produit à un prospect.
- **Clerk** : nous utilisons l'instance gratuite « Development », faite pour les essais : 100 utilisateurs, 100 e-mails par mois, un bandeau « Development mode » visible. Avant le premier vrai client, il faudra **un nom de domaine à nous** (environ 10 à 15 $ par an) pour passer en instance « Production ». Les rôles sont rangés dans notre base : pas d'option à 100 $/mois.
- **Neon** gratuit : la base s'endort après 5 minutes sans visite ; la première page après une pause met une à deux secondes de plus.
- **Clerk** et **Anthropic** ne proposent pas d'hébergement en Europe ; **E2B** seulement sur l'offre à 150 $/mois.

---

## Vos tâches, dans l'ordre (à faire à la fin du développement)

Vous avez choisi de tout faire à la fin. Le moment venu, je vous donnerai ces étapes **une par une** et j'attendrai votre confirmation entre chacune. Cette liste sert de plan.

| Ordre | Tâche | Section | Durée | État |
|---|---|---|---|---|
| 1 | Mettre l'application en ligne sur Vercel | 1 | 5 min | **fait** |
| 2 | Rendre le dépôt `buildswipe` privé | 2 | 2 min | à faire |
| 3 | Créer la base Neon et la relier à Vercel | 3 | 5 min | à faire |
| 4 | Créer l'application Clerk et poser ses deux clés | 4 | 10 min | à faire |
| 5 | Fabriquer les clés sur `/setup` et les poser dans Vercel | 5 | 5 min | à faire |
| 6 | Redéployer | 6 | 2 min | à faire |
| 7 | Créer la GitHub App depuis `/setup`, poser ses six valeurs, redéployer | 7 | 5 min | à faire |
| 8 | Créer le dépôt vide `buildswipe-demo` | 8 | 3 min | à faire |
| 9 | Créer votre compte et votre espace dans BuildSwipe, brancher le dépôt de démonstration | 9 | 5 min | à faire |
| 10 | Connecter votre abonnement Claude et lancer le test | 10 | 10 min | à faire |
| 11 | Créer le compte E2B, me confier la clé par formulaire pour fabriquer le gabarit, la poser dans Vercel | 11 | 10 min | à faire |
| 12 | Créer le compte Anthropic Console, acheter 5 $ de crédit, poser la clé | 12 | 5 min | à faire (étape 5) |
| 13 | Créer le magasin de fichiers **privé** (Vercel Blob), le relier au projet, redéployer, mettre à jour les workflows du dépôt de démonstration | 14 | 5 min | à faire (étape 6) |
| 14 | Faire le parcours complet sur le dépôt de démonstration, depuis votre téléphone (liste de contrôle : `docs/JOURNAL.md`, session 8) | — | 30 min | à faire |
| 15 | Facultatif : Resend, pour recevoir aussi les notifications par e-mail (demande un nom de domaine) | 13 | 15 min | facultatif |

Les libellés des boutons de GitHub, Neon, Clerk et Vercel sont repris de leurs documentations ; je ne les ai pas cliqués moi-même.

---

## 1. Vercel — à faire maintenant (5 minutes)

C'est ce qui vous permet d'essayer le deck sur votre téléphone.

1. Ouvrez <https://vercel.com/signup>.
2. Choisissez l'offre **Hobby**.
3. Cliquez **Continue with GitHub** et acceptez la connexion avec votre compte GitHub.
4. Une fois dans le tableau de bord, cliquez **Add New…** puis **Project**.
5. Dans la liste « Import Git Repository », cherchez **buildswipe**. S'il n'apparaît pas, cliquez **Adjust GitHub App Permissions**, cochez le dépôt **buildswipe**, validez, puis revenez.
6. Cliquez **Import** à côté de **buildswipe**.
7. Ne changez aucun réglage. Cliquez **Deploy**.
8. Attendez environ une minute. Quand la page de félicitations s'affiche, cliquez sur l'aperçu du site.
9. Copiez l'adresse (elle ressemble à `buildswipe-xxxx.vercel.app`) et envoyez-la-moi.

Ensuite, sur votre téléphone, ouvrez cette adresse suivie de `/deck`.

## 2. Rendre le dépôt GitHub privé (2 minutes)

Je n'ai pas le droit de changer ce réglage à votre place.

1. Ouvrez <https://github.com/mashedpotato548/buildswipe>.
2. Cliquez l'onglet **Settings** (en haut à droite de la barre d'onglets).
3. Descendez tout en bas de la page, jusqu'au cadre rouge **Danger Zone**.
4. Sur la ligne **Change repository visibility**, cliquez **Change visibility**, puis **Change to private**.
5. Confirmez dans les fenêtres qui suivent (GitHub demande de cliquer deux ou trois fois, et parfois votre mot de passe).

Vercel continue de fonctionner avec un dépôt privé.

## 3. Neon, la base de données — (5 minutes)

Le plus simple : laisser Neon poser lui-même ses réglages dans Vercel.

1. Ouvrez <https://console.neon.tech/signup> et connectez-vous avec **GitHub**.
2. Création du projet : nom **buildswipe**, région **AWS Europe (Frankfurt)**. Cliquez **Create project**.
3. Dans le menu de gauche, cliquez **Integrations**.
4. Dans la carte **Vercel**, cliquez **Add**, puis **Install from Vercel Marketplace**.
5. Sur la page Vercel qui s'ouvre, cliquez **Install**, puis **Link Existing Neon Account**, puis **Continue**.
6. Choisissez le projet Vercel **buildswipe**, le projet Neon **buildswipe**, laissez la branche et le rôle proposés.
7. Cliquez **Connect**, puis **Done**.

Résultat attendu : dans Vercel, projet **buildswipe** → **Settings** → **Environment Variables**, deux lignes sont apparues : `DATABASE_URL` et `DATABASE_URL_UNPOOLED`. Dites-moi si vous les voyez.

## 4. Clerk, la connexion — (10 minutes)

1. Ouvrez <https://dashboard.clerk.com/sign-up> et créez un compte.
2. Cliquez **Create application**. Nom : **BuildSwipe**. Laissez **Email** coché (et **Google** si vous voulez). Cliquez **Create application**.
3. Restez en mode **Development** (affiché en haut de la page).
4. Dans le menu, ouvrez **Configure**, puis **API keys**. Deux valeurs s'y trouvent : **Publishable key** (commence par `pk_test_`) et **Secret key** (commence par `sk_test_`).
5. Dans un autre onglet, ouvrez Vercel → projet **buildswipe** → **Settings** → **Environment Variables**.
6. Ajoutez une ligne : nom `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, valeur = la **Publishable key** copiée depuis Clerk. Cliquez **Save**.
7. Ajoutez une ligne : nom `CLERK_SECRET_KEY`, valeur = la **Secret key** copiée depuis Clerk. Cliquez **Save**.

## 5. Clés fabriquées par l'application — (5 minutes)

Ces valeurs se fabriquent dans votre navigateur ; personne d'autre ne les voit.

1. Ouvrez <https://buildswipe.vercel.app/setup>.
2. Cliquez **Generate keys** une seule fois (chaque clic fabrique de nouvelles valeurs : toutes doivent venir du même clic). Gardez l'onglet ouvert. Quatre lignes apparaissent.
3. Dans un autre onglet : Vercel → projet **buildswipe** → **Settings** → **Environment Variables**.
4. Pour chacune des quatre lignes (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `APP_SECRET`, `APP_URL`) : dans Vercel, ajoutez une ligne portant ce nom ; pour la valeur, cliquez **Copy** à côté de la ligne dans la page `/setup`, collez, puis **Save**.

## 6. Redéployer — après chaque ajout de clés

Vercel ne prend les nouvelles valeurs qu'au déploiement suivant.

1. Vercel → projet **buildswipe** → onglet **Deployments**.
2. Sur la première ligne, cliquez les trois points **…**, puis **Redeploy**, puis **Redeploy**.
3. Attendez la pastille verte **Ready** (environ une minute).

## 7. La GitHub App de BuildSwipe — (5 minutes)

C'est elle qui permet à BuildSwipe d'agir dans un dépôt. La page `/setup` la crée pour vous avec les bons réglages. À faire **après** la section 6 (la page doit afficher « Ready » pour « Application secret »).

1. Vérifiez que vous êtes connecté à GitHub dans ce navigateur.
2. Ouvrez <https://buildswipe.vercel.app/setup>.
3. Cliquez **Create the GitHub App**.
4. GitHub affiche une page de confirmation avec le nom **BuildSwipe**. Si GitHub dit que le nom est déjà pris, remplacez-le par **BuildSwipe** suivi de votre pseudo. Cliquez le bouton vert **Create GitHub App**.
5. Vous revenez sur BuildSwipe, page **GitHub App created**, avec six lignes. **Ne fermez pas cet onglet** : ces valeurs ne sont affichées qu'une fois.
6. Dans Vercel → **Settings** → **Environment Variables**, ajoutez les six lignes une par une (nom à gauche, **Copy** puis coller à droite, **Save**) : `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY`.
7. Redéployez (section 6).

Si l'onglet a été fermé trop tôt : supprimez l'App sur GitHub (votre photo → **Settings** → **Developer settings** → **GitHub Apps** → **BuildSwipe** → **Advanced** → **Delete GitHub App**) et recommencez au point 2.

## 8. Le dépôt de démonstration — (3 minutes)

Je n'ai pas le droit de créer un dépôt à votre place. Vous créez un dépôt vide, j'y dépose l'application d'exemple.

1. Ouvrez <https://github.com/new>.
2. **Repository name** : `buildswipe-demo`.
3. Cochez **Private**.
4. Ne cochez rien d'autre (pas de README, pas de .gitignore).
5. Cliquez **Create repository**.
6. Dites-moi « le dépôt de démonstration est créé ». Je vous dirai alors comment me le rendre accessible, puis j'y pousserai l'application.

## 9. Brancher le dépôt de démonstration dans BuildSwipe — (5 minutes)

1. Dans BuildSwipe, ouvrez votre espace → **Settings** → **Repositories** → **Connect GitHub**.
2. La première fois, l'écran indique que l'App n'est installée nulle part : cliquez **Install on GitHub**.
3. Sur GitHub : choisissez votre compte, cochez **Only select repositories**, choisissez **buildswipe-demo**, cliquez **Install**, puis **Authorize** si GitHub le demande.
4. De retour dans BuildSwipe, cliquez **Connect** à côté de `buildswipe-demo`.
5. Sur la liste de contrôle, cliquez **Propose setup**, puis **Open pull request**.
6. Sur GitHub, cliquez **Merge pull request**, puis **Confirm merge**.
7. Revenez sur BuildSwipe : la ligne « Workflow files present » passe au vert en quelques secondes.

## 10. Votre jeton Claude — (10 minutes)

L'écran **Connect Claude** de BuildSwipe vous guide pas à pas (installer Claude Code, lancer `claude setup-token`, coller le jeton **dans GitHub**, jamais dans BuildSwipe ni dans notre discussion, puis **Run a test**). Il faut un abonnement Claude payant.

## 11. E2B — pour l'étape 4

1. Ouvrez <https://e2b.dev> et cliquez **Sign up** (connexion avec GitHub).
2. Restez sur l'offre **Hobby** (gratuite).
3. Dans le tableau de bord d'E2B, ouvrez la page des clés (**API Keys**) et créez une clé.
4. Je vous ouvrirai alors un **formulaire sécurisé** pour me la confier le temps de fabriquer le « gabarit » (l'image qui contient Node, Python, PHP, PostgreSQL, Redis et Git). Ne la collez jamais dans notre discussion.
5. Posez la même clé dans Vercel sous le nom `E2B_API_KEY`, puis redéployez (section 6).
6. Dans BuildSwipe, sur la page du dépôt de démonstration : **Propose setup** (mise à jour des fichiers de workflow), fusionnez la pull request sur GitHub, puis **Set up preview** → **Analyse the repository** → relisez → **Test preview**.

Les libellés d'E2B ne sont pas vérifiés : leur site n'est pas lisible depuis mes sessions.

## 12. Anthropic Console — pour l'étape 5

1. Ouvrez <https://platform.claude.com> et créez un compte (distinct de votre abonnement Claude).
2. Dans **Billing**, achetez **5 $** de crédit.
3. Ouvrez la page des clés (**API keys**) et créez une clé. Copiez-la.
4. Dans Vercel, ajoutez-la sous le nom `ANTHROPIC_API_KEY` (comme les autres clés, section 6), puis redéployez.
5. Ouvrez `https://buildswipe.vercel.app/setup` : la ligne « Request sheets written by AI (Anthropic API) » doit passer à « Ready ».
6. Dans BuildSwipe, sur la page du dépôt de démonstration : **Propose setup** (les fichiers de workflow passent en version 3), puis fusionnez la pull request sur GitHub.
7. Ouvrez **Requests** → **New request**, décrivez une petite fonctionnalité, relisez la fiche, puis **Confirm and build**.

Cette clé sert à **notre** application (rédiger les fiches). Elle n'a rien à voir avec votre abonnement Claude, qui reste dans GitHub. Sans cette clé, tout fonctionne quand même : la fiche se remplit à la main. Les libellés de la console Anthropic ne sont pas vérifiés depuis mes sessions.

## 13. Resend — facultatif (e-mails en plus des notifications)

Pas nécessaire : sans Resend, tout fonctionne avec les notifications du téléphone. Les invitations partent par Clerk. Avec Resend, chaque notification est aussi envoyée par e-mail. **Resend demande un nom de domaine à vous** (pour l'adresse d'expédition) : sans domaine, passez cette section.

1. Ouvrez <https://resend.com/signup>. Offre **Free**.
2. Dans **Domains**, ajoutez votre nom de domaine et suivez les instructions de vérification (des lignes à copier chez le vendeur du domaine).
3. Dans **API Keys**, créez une clé. Copiez-la.
4. Dans Vercel, ajoutez-la sous le nom `RESEND_API_KEY` (comme les autres clés, section 6).
5. Toujours dans Vercel, ajoutez `EMAIL_FROM` avec la valeur `BuildSwipe <notifications@votre-domaine>` (remplacez par votre domaine vérifié).
6. Redéployez (section 6).

Je n'ai pas pu lire le site de Resend depuis mes sessions : les libellés et les limites de l'offre gratuite sont à vérifier sur place. L'envoi réel n'a pas été essayé.

## 14. Vercel Blob, le rangement des vidéos — pour l'étape 6 (5 minutes)

Les vidéos des tests et les images jointes aux demandes sont rangées dans un « magasin » de fichiers chez Vercel. Il doit être **privé** : personne ne peut ouvrir un fichier sans un lien signé par BuildSwipe.

1. Ouvrez Vercel → projet **buildswipe** → onglet **Storage**.
2. Cliquez **Create Database** (ou **Create**), puis choisissez **Blob**.
3. Nom : **buildswipe-files**. Accès : **Private**. Région : **Frankfurt** si le choix est proposé. Cliquez **Create**.
4. Quand Vercel propose de relier le magasin à un projet, choisissez **buildswipe** et gardez les trois environnements cochés. Vercel ajoute tout seul la clé `BLOB_READ_WRITE_TOKEN`.
5. Redéployez (section 6).
6. Ouvrez `https://buildswipe.vercel.app/setup` : la ligne « QA recordings storage (Vercel Blob) » doit passer à « Ready ».
7. Dans BuildSwipe, sur la page du dépôt de démonstration : **Propose setup** (les fichiers de workflow passent en version 4), puis fusionnez la pull request sur GitHub.
8. Faites une nouvelle demande : après l'aperçu, l'étape **Testing** apparaît, puis les résultats filmés.

Sans ce magasin, tout le reste fonctionne : les demandes passent de l'aperçu à « prêt » sans tests filmés, et l'ajout d'images n'est pas proposé. Je n'ai pas pu lire la documentation de Vercel depuis mes sessions : les libellés de cet écran, et en particulier le choix **Private**, sont à confirmer ensemble le moment venu. Si l'écran ne propose pas d'accès privé, arrêtez-vous à l'étape 3 et dites-le-moi.
