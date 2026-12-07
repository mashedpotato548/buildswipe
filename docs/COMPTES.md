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
| Resend (option) | E-mails | Free | 0 $ | étape 2, facultatif |
| Abonnement Claude | Faire coder l'agent (un par Requester) | Pro ou plus | celui que vous avez déjà | étape 3 |

**Total pour démarrer : 0 $.** Puis environ 25 $ le premier mois où l'on passe Vercel en Pro et où l'on achète le crédit Anthropic.

Points d'attention :

- **Vercel Hobby** interdit l'usage commercial. Convenable pour vos essais personnels ; à passer en Pro (20 $/mois) avant de montrer le produit à un prospect.
- **Clerk** : nous utilisons l'instance gratuite « Development », faite pour les essais : 100 utilisateurs, 100 e-mails par mois, un bandeau « Development mode » visible. Avant le premier vrai client, il faudra **un nom de domaine à nous** (environ 10 à 15 $ par an) pour passer en instance « Production ». Les rôles sont rangés dans notre base : pas d'option à 100 $/mois.
- **Neon** gratuit : la base s'endort après 5 minutes sans visite ; la première page après une pause met une à deux secondes de plus.
- **Clerk** et **Anthropic** ne proposent pas d'hébergement en Europe ; **E2B** seulement sur l'offre à 150 $/mois.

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

## 3. Neon, la base de données — étape 2 (5 minutes)

Le plus simple : laisser Neon poser lui-même ses réglages dans Vercel.

1. Ouvrez <https://console.neon.tech/signup> et connectez-vous avec **GitHub**.
2. Création du projet : nom **buildswipe**, région **AWS Europe (Frankfurt)**. Cliquez **Create project**.
3. Dans le menu de gauche, cliquez **Integrations**.
4. Dans la carte **Vercel**, cliquez **Add**, puis **Install from Vercel Marketplace**.
5. Sur la page Vercel qui s'ouvre, cliquez **Install**, puis **Link Existing Neon Account**, puis **Continue**.
6. Choisissez le projet Vercel **buildswipe**, le projet Neon **buildswipe**, laissez la branche et le rôle proposés.
7. Cliquez **Connect**, puis **Done**.

Résultat attendu : dans Vercel, projet **buildswipe** → **Settings** → **Environment Variables**, deux lignes sont apparues : `DATABASE_URL` et `DATABASE_URL_UNPOOLED`. Dites-moi si vous les voyez.

## 4. Clerk, la connexion — étape 2 (10 minutes)

1. Ouvrez <https://dashboard.clerk.com/sign-up> et créez un compte.
2. Cliquez **Create application**. Nom : **BuildSwipe**. Laissez **Email** coché (et **Google** si vous voulez). Cliquez **Create application**.
3. Restez en mode **Development** (affiché en haut de la page).
4. Dans le menu, ouvrez **Configure**, puis **API keys**. Deux valeurs s'y trouvent : **Publishable key** (commence par `pk_test_`) et **Secret key** (commence par `sk_test_`).
5. Dans un autre onglet, ouvrez Vercel → projet **buildswipe** → **Settings** → **Environment Variables**.
6. Ajoutez une ligne : nom `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, valeur = la **Publishable key** copiée depuis Clerk. Cliquez **Save**.
7. Ajoutez une ligne : nom `CLERK_SECRET_KEY`, valeur = la **Secret key** copiée depuis Clerk. Cliquez **Save**.

## 5. Clés des notifications — étape 2 (5 minutes)

Ces deux clés se fabriquent dans votre navigateur ; personne d'autre ne voit la clé privée.

1. Ouvrez <https://buildswipe.vercel.app/setup>.
2. Cliquez **Generate a pair** une seule fois (chaque clic fabrique une nouvelle paire : les deux valeurs doivent venir du même clic). Gardez l'onglet ouvert.
3. Dans Vercel → **Settings** → **Environment Variables**, ajoutez une ligne nommée `NEXT_PUBLIC_VAPID_PUBLIC_KEY` ; pour la valeur, cliquez **Copy** à côté de la première ligne de la page `/setup` et collez. **Save**.
4. Ajoutez une ligne nommée `VAPID_PRIVATE_KEY` ; valeur = **Copy** à côté de la deuxième ligne. **Save**.
5. Ajoutez une ligne nommée `APP_URL`, valeur `https://buildswipe.vercel.app`. **Save**.

## 6. Redéployer — après avoir ajouté des clés

Vercel ne prend les nouvelles valeurs qu'au déploiement suivant.

1. Vercel → projet **buildswipe** → onglet **Deployments**.
2. Sur la première ligne, cliquez les trois points **…**, puis **Redeploy**, puis **Redeploy**.
3. Attendez la pastille verte **Ready** (environ une minute).

## 7. E2B — pour l'étape 4

1. Ouvrez <https://e2b.dev> et cliquez **Sign up** (connexion avec GitHub).
2. Restez sur l'offre **Hobby**.

## 8. Anthropic Console — pour l'étape 5

1. Ouvrez <https://platform.claude.com> et créez un compte (distinct de votre abonnement Claude).
2. Dans **Billing**, achetez **5 $** de crédit.

## 9. Resend — facultatif

Pas nécessaire pour l'instant : les invitations partent par Clerk. Resend demandera un nom de domaine.

1. Ouvrez <https://resend.com/signup>. Offre **Free**.
