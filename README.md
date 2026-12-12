# Watine (ex-ونسة احلام / Wanasa Ahlam)

> Détecteur de mensonge intégré : /detecteur (alias /mensonge).

Application de discussion en ligne, en arabe (par défaut, de droite à gauche) et en français.
Construite à partir du squelette d'Abdoulaye Habib : **Node.js + Express + Socket.io**.

## Fonctions
- Comptes : e-mail + mot de passe (bcrypt + JWT), pseudo, photo de profil, statut en ligne.
- Salons publics (« Général » par défaut), création de salons, messages privés 1-à-1.
- Historique enregistré avec pagination, indicateur « écrit… », heures, compteurs de non-lus.
- Envoi de photos (compressées dans le navigateur, max 1280 px, affichées dans le fil).
- Arabe / français, mode clair / sombre, mobile d'abord, PWA (ajout à l'écran d'accueil).
- Sécurité : tout le texte est affiché avec `textContent`, limites de débit et de longueur,
  signalement, blocage, rôle admin (suppression de messages, bannissement), pages
  `/privacy` et `/terms`, suppression de compte.
- `GET /healthz`, tests Vitest (`npm test`).

## Lancer en local
```bash
npm install && npm run build
cp .env.example .env   # puis remplir
node --env-file=.env server.js
```
Tests d'intégration (base Postgres jetable) : `TEST_DATABASE_URL=postgres://... npm test`.

Voir `NOTES.md` pour l'hébergement et les détails.
