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
