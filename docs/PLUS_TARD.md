# Plus tard

Idées notées en chemin, hors périmètre du MVP. On n'y touche pas maintenant.

- **Sens du swipe en arabe (droite à gauche).** Faut-il inverser « droite = fusionner » ? À tester avec des utilisateurs avant de traduire.
- **Annulation côté serveur.** Aujourd'hui la fenêtre de 5 secondes vit sur l'appareil. Une version serveur (décision enregistrée tout de suite, exécutée 5 secondes plus tard) résisterait mieux à un téléphone qui s'éteint. À décider à l'étape 7.
- **Avance automatique dans le lecteur QA**, façon « stories », quand une vidéo se termine.
- **Mode hors ligne** : consulter les cartes déjà chargées sans réseau.
- **Raisons de refus personnalisables** par entreprise.
- **Vitesse de lecture** (×1,5, ×2) dans le lecteur QA.
- **Applications natives** iOS et Android (prévu par le brief, après le MVP).
- **Rattrapage après les heures calmes** : envoyer au réveil un résumé des notifications retenues pendant la nuit (aujourd'hui elles ne sont pas renvoyées ; le badge reste juste).
- **E-mails par Resend** (notifications et invitations à nos couleurs) : demande une clé et un nom de domaine.
- **Nom de domaine + instance Clerk « Production »** : nécessaire avant le premier vrai client (retire le bandeau « Development mode » et les limites de 100 utilisateurs / 100 e-mails par mois).
- **Sécurité au niveau des lignes (RLS) dans Postgres**, en seconde barrière derrière le filtre par entreprise.
- **Transfert de propriété et suppression d'un espace de travail** ; quitter un espace soi-même.
- **Liste des appareils abonnés** aux notifications, avec retrait à distance.
- **Drizzle 1.0** quand elle sera stable (fera aussi disparaître les 4 alertes `npm audit` de l'outil de développement).
- **Si GitHub refuse la lecture d'un secret par un nom calculé** (`secrets[inputs.claude_secret]`, non écrit dans sa documentation) : repli = une petite modification du fichier de workflow par Requester, proposée par pull request, qui cite son secret par son nom exact.
- **Rendre la GitHub App publique** (installable par d'autres comptes) au premier client extérieur.
- **Plusieurs comptes GitHub par Admin** et choix de l'installation quand il y en a beaucoup ; pagination au-delà de 100 dépôts par installation.
- **Renouvellement du jeton Claude** : rappeler au Requester un mois avant l'expiration (le jeton dure un an).
- **Vérifier la présence du secret sans lancer d'exécution** : demanderait la permission « Secrets » ; écarté pour l'instant.
- **Si E2B refuse la règle de pare-feu dans la sandbox** (non vérifié) : fermer tout le trafic public de la sandbox (`allowPublicTraffic: false`) et faire passer les visites par un relais chez nous qui ajoute le jeton de trafic d'E2B.
- **Identité du workflow par GitHub (OIDC)** à la place de notre jeton de tâche : GitHub signerait lui-même « cette exécution vient de tel dépôt ». Demande la permission `id-token` dans le fichier de workflow.
- **Révoquer le jeton de lecture du code** dès la fin de la récupération, au lieu d'attendre son expiration (une heure).
- **Aperçus restés ouverts après la désinstallation de l'App** : aujourd'hui ils s'éteignent seuls (pause à 15 minutes, destruction à 7 jours) ; les détruire tout de suite.
- **Plusieurs applications dans un même dépôt** (monorepo avec deux serveurs) : une seule commande de démarrage par dépôt pour l'instant.
- **Autres bases** (MySQL, MongoDB) dans le gabarit de sandbox.
- **Liste de commandes de l'agent par dépôt** : aujourd'hui une liste générale (npm, pnpm, yarn, bun, node, python, pip, pytest, composer, php, make) ; un dépôt en Go, Ruby ou Java demandera d'en ajouter, idéalement depuis ses réglages.
- **Cacher les variables d'environnement aux sous-processus de l'agent** (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, lu dans la documentation de l'action) : une barrière de plus, à essayer sur une vraie exécution.
- **Branches d'attente oubliées** (`buildswipe/staged/…`) quand une exécution meurt entre la poussée et notre lecture : les supprimer au passage suivant ou par un ménage périodique.
- **Annuler une demande** (brouillon ou en cours) et arrêter l'exécution GitHub correspondante.
- **Suggestions de l'IA pendant la saisie** de la fiche (réécrire un critère, proposer un test).
- **Lien « Requests » dans la barre pour un Validator** : il voit déjà la liste par son adresse ; ses cartes arrivent à l'étape 7.
- **Fiche en français ou en arabe** : aujourd'hui toujours en anglais, quelle que soit la langue de la demande.
