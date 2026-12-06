# Comptes à créer

Prix relevés le 6 décembre 2026. **Attention :** seules les pages de GitHub et d'Anthropic ont pu être lues directement ; pour les autres (Vercel, Neon, Clerk, E2B, Resend), le réseau de la session bloquait le site et les chiffres viennent de résumés de recherche. Vérifiez le prix affiché au moment de créer le compte, et dites-moi s'il diffère.

Les noms exacts des boutons peuvent avoir changé : si un écran ne ressemble pas à ce qui est écrit, envoyez-moi une capture.

## Vue d'ensemble

| Service | À quoi il sert | Offre à choisir | Coût pendant le test | Nécessaire à partir de |
|---|---|---|---|---|
| GitHub | Le code, les agents | Free | 0 $ | déjà fait |
| Vercel | Mettre l'application en ligne | Hobby, puis Pro avant toute démonstration commerciale | 0 $, puis 20 $/mois | **maintenant** |
| Neon | Base de données | Free | 0 $ | étape 2 |
| Clerk | Connexion, équipes, invitations | Free | 0 $ | étape 2 |
| Anthropic Console | L'IA de notre application (fiche, résumé) | Paiement à l'usage | 5 $ de crédit minimum, quelques centimes par mois | étape 5 |
| E2B | Les aperçus (sandboxes) | Hobby | 0 $ (100 $ de crédit offert une fois) | étape 4 |
| Resend (option) | E-mails | Free | 0 $ | étape 2, facultatif |
| Abonnement Claude | Faire coder l'agent (un par Requester) | Pro ou plus | celui que vous avez déjà | étape 3 |

**Total pour démarrer : 0 $.** Puis environ 25 $ le premier mois où l'on passe Vercel en Pro et où l'on achète le crédit Anthropic.

Points d'attention :

- **Vercel Hobby** interdit l'usage commercial. Convenable pour vos essais personnels ; à passer en Pro (20 $/mois) avant de montrer le produit à un prospect.
- **Clerk** : les rôles personnalisés seraient une option payante (100 $/mois) en production. Je propose de ranger nos trois rôles dans notre propre base, ce qui évite ce coût (voir ma question).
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

## 2. Neon — pour l'étape 2

1. Ouvrez <https://console.neon.tech/signup> et connectez-vous avec GitHub.
2. À la création du projet : nom **atlas**, région **AWS Europe (Frankfurt)**.
3. Cliquez **Create project**. Je vous dirai ensuite quelle valeur copier, et où.

## 3. Clerk — pour l'étape 2

1. Ouvrez <https://dashboard.clerk.com/sign-up> et créez un compte.
2. Créez une application nommée **Atlas**, avec la connexion par **Email** activée.
3. Restez en mode **Development**. Je vous guiderai pour la suite.

## 4. E2B — pour l'étape 4

1. Ouvrez <https://e2b.dev> et cliquez **Sign up** (connexion avec GitHub).
2. Restez sur l'offre **Hobby**.

## 5. Anthropic Console — pour l'étape 5

1. Ouvrez <https://platform.claude.com> et créez un compte (distinct de votre abonnement Claude).
2. Dans **Billing**, achetez **5 $** de crédit.

## 6. Resend — facultatif

1. Ouvrez <https://resend.com/signup>. Offre **Free**.

Vous n'avez à copier aucune clé pour l'instant. Je vous demanderai chacune au moment voulu, une à la fois.
