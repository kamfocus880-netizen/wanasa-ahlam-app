# NOTES — ونسة احلام (Wanasa Ahlam)

_Créé le 11 décembre 2026 (heure de N'Djamena, UTC+1) à partir du squelette d'Abdoulaye
(`/workspace/app-check/ونسة احلام/` : « Json .txt » = page socket.io, « Json3.txt » = serveur
Express/Socket.io ; « Json2.txt », script Python vide de mise à jour, n'est pas repris)._

## Adresses
- Site : https://wanasa-ahlam.onrender.com
- Code (public, branché sur Render) : https://github.com/kamfocus880-netizen/wanasa-ahlam-app
- Dépôt privé `kamfocus880-netizen/wanasa-ahlam` : première copie. Render ne peut pas lire les dépôts
  privés de ce compte (l'app GitHub de Render n'y a pas accès), d'où le dépôt public `-app`.
  Le dépôt privé peut être supprimé ou gardé comme sauvegarde.
- Render : service `srv-dcdj86m7bikc73eghqe0` (« wanasa-ahlam »), offre **free**, Francfort,
  autoDeploy **désactivé** → après un push, lancer `trigger_deploy`.
- Copie locale : `/workspace/wanasa-ahlam` (captures dans `shots/`).

## Données
- Supabase : le compte gratuit est déjà à sa limite de 2 projets actifs (création refusée le 11/12/2026).
  Tout est donc dans le projet Kam Focus `uobhydbjafycccreplkr`, **uniquement** dans le schéma
  Postgres séparé `wanasa`, propriété d'un rôle dédié `wanasa_app` (aucun droit sur `public`,
  `auth` ou `storage` ; schéma non exposé à l'API REST ; RLS activée sans politique sur chaque table).
  Aucune table, aucun bucket, aucun réglage d'auth ou modèle d'e-mail de Kam Focus n'a été modifié.
  Le projet `xmmhovyoznnbwbommmif` n'a pas été touché.
- Création faite une fois avec le compte postgres (via MCP) :
  `CREATE ROLE wanasa_app LOGIN PASSWORD '…' …; GRANT wanasa_app TO postgres;
   CREATE SCHEMA wanasa AUTHORIZATION wanasa_app; REVOKE ALL ON SCHEMA wanasa FROM PUBLIC;`
  Les tables sont créées par le serveur au démarrage (`src/schema.sql`, idempotent).
- Comptes : **authentification propre à l'app** (e-mail + mot de passe, bcrypt + JWT 30 jours) dans
  `wanasa.users`, pour ne pas mélanger avec les utilisateurs Supabase Auth de Kam Focus.
  Pas de code par e-mail : il faudrait un service d'envoi d'e-mails (SMTP) dédié.
- Photos : compressées dans le navigateur (JPEG, 1280 px max ; avatars 384 px), stockées dans
  `wanasa.media` (bytea) et servies par `/media/<uuid>`. Pas de bucket Storage : il aurait fallu
  une clé service_role de Kam Focus. ⚠️ La base gratuite fait 500 Mo, partagés avec Kam Focus
  (~14 Mo utilisés au départ) ; une photo ≈ 100-250 Ko.
- Pour tout effacer un jour : `DROP SCHEMA wanasa CASCADE; DROP ROLE wanasa_app;`

## Variables d'environnement (Render)
`NODE_VERSION=22`, `DB_HOSTS` (poolers Supabase eu-west-1, essayés dans l'ordre), `DB_PORT=5432`,
`DB_NAME=postgres`, `DB_USER=wanasa_app.uobhydbjafycccreplkr`, `DB_PASSWORD`, `JWT_SECRET`.
Les deux secrets ont été générés sur la box (`/workspace/wanasa-ahlam/.secrets/`, non versionné).

## Admin
Admin = le **premier compte créé** OU l'e-mail **kamfocus880@gmail.com** (toujours admin, même
à la connexion). L'admin voit 🛡 (signalements), peut supprimer n'importe quel message, bannir,
supprimer un salon (sauf « Général »).

## Sécurité
Texte affiché uniquement avec `textContent` ; CSP stricte (aucun script inline) ; 2000 caractères
max ; 6 messages / 6 s et 40 / min par personne ; 12 tentatives de connexion / min par IP ;
20 photos / min ; 5 salons / heure ; type d'image vérifié par les octets (pas de SVG) ;
signalement, blocage (cache ses messages, interdit les MP), bannissement (déconnexion immédiate),
suppression de compte, pages `/privacy` et `/terms`.

## API
`GET /healthz` · `POST /api/signup` · `POST /api/login` · `GET|PATCH|DELETE /api/me` ·
`POST /api/media` · `GET /media/:id` · `GET|POST /api/rooms` · `DELETE /api/rooms/:id` (admin) ·
`GET /api/rooms/:id/messages?before=&limit=` · `POST /api/rooms/:id/read` · `POST /api/dm` ·
`GET /api/users?q=` · `GET|POST|DELETE /api/blocks[/:uid]` · `POST /api/reports` ·
`GET /api/admin/reports` · `POST /api/admin/reports/:id/resolve` · `DELETE /api/messages/:id` ·
`POST /api/admin/users/:id/ban`.
Socket.io : `msg:send`, `typing`, `room:read` → `msg:new`, `msg:deleted`, `typing`, `presence`,
`presence:list`, `room:new`, `room:deleted`, `user:update`.

## Tests
- `npm test` : 14 tests unitaires (règles) + 9 tests d'intégration si `TEST_DATABASE_URL` pointe vers
  un Postgres jetable (⚠️ ils vident les tables du schéma `wanasa` : jamais sur la vraie base).
  En local : Postgres 17 sur le port 55432 (`/tmp/wanasa-pg`).
- `e2e/e2e.js` (puppeteer-core + Chrome) : 2 comptes, salon, MP, photo, captures AR/FR, puis
  suppression des comptes. `cd e2e && npm i && BASE=https://wanasa-ahlam.onrender.com node e2e.js`.

## Limites de l'offre gratuite
- Render free : le serveur s'endort après ~15 min sans visite ; le premier chargement suivant prend
  ~30-60 s (un bandeau « démarrage du serveur » s'affiche). 750 h/mois gratuites par compte
  (partagées avec Kam Focus, aussi en free).
- Supabase free : 500 Mo de base partagés avec Kam Focus ; un projet inactif 7 jours peut être mis
  en pause (Kam Focus étant actif, ça ne devrait pas arriver).
