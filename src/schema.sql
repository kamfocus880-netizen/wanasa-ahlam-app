-- Watine (ex-ونسة احلام) — everything lives in its own schema "wanasa".
-- Owned by the dedicated role wanasa_app; nothing outside this schema is touched.
-- Automatically creates schema "wanasa" on fresh databases if missing.

CREATE SCHEMA IF NOT EXISTS wanasa;

CREATE TABLE IF NOT EXISTS wanasa.media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id bigint,
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wanasa.users (
  id bigserial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  pass_hash text NOT NULL,
  pseudo text NOT NULL,
  avatar_id uuid REFERENCES wanasa.media(id) ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  banned boolean NOT NULL DEFAULT false,
  lang text NOT NULL DEFAULT 'ar',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_pseudo_lower ON wanasa.users (lower(pseudo));

CREATE TABLE IF NOT EXISTS wanasa.rooms (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  is_dm boolean NOT NULL DEFAULT false,
  created_by bigint REFERENCES wanasa.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wanasa.room_members (
  room_id bigint NOT NULL REFERENCES wanasa.rooms(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  last_read_id bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS room_members_user ON wanasa.room_members (user_id);

CREATE TABLE IF NOT EXISTS wanasa.messages (
  id bigserial PRIMARY KEY,
  room_id bigint NOT NULL REFERENCES wanasa.rooms(id) ON DELETE CASCADE,
  user_id bigint REFERENCES wanasa.users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  media_id uuid REFERENCES wanasa.media(id) ON DELETE SET NULL,
  deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_room_id ON wanasa.messages (room_id, id DESC);

CREATE TABLE IF NOT EXISTS wanasa.blocks (
  blocker_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  blocked_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS wanasa.reports (
  id bigserial PRIMARY KEY,
  reporter_id bigint REFERENCES wanasa.users(id) ON DELETE SET NULL,
  target_user_id bigint REFERENCES wanasa.users(id) ON DELETE CASCADE,
  message_id bigint REFERENCES wanasa.messages(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Defense in depth: RLS on, no policies => API roles (anon/authenticated) can never read these
-- tables even if the schema were exposed. The owner role used by the server bypasses RLS.
ALTER TABLE wanasa.media ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.reports ENABLE ROW LEVEL SECURITY;

INSERT INTO wanasa.rooms (name, slug, is_dm) VALUES ('Général', 'general', false)
ON CONFLICT (slug) DO NOTHING;

-- ===== Watine (ex-ونسة احلام) : jeux, pièces, humeur, moments, cadeaux =====
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS coins integer NOT NULL DEFAULT 500;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS xp integer NOT NULL DEFAULT 0;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS mood text;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS mood_day date;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS wheel_at timestamptz;

CREATE TABLE IF NOT EXISTS wanasa.moments (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'text',
  body text NOT NULL DEFAULT '',
  media_id uuid REFERENCES wanasa.media(id) ON DELETE SET NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moments_id_desc ON wanasa.moments (id DESC);

CREATE TABLE IF NOT EXISTS wanasa.moment_likes (
  moment_id bigint NOT NULL REFERENCES wanasa.moments(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  PRIMARY KEY (moment_id, user_id)
);

CREATE TABLE IF NOT EXISTS wanasa.moment_comments (
  id bigserial PRIMARY KEY,
  moment_id bigint NOT NULL REFERENCES wanasa.moments(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moment_comments_m ON wanasa.moment_comments (moment_id, id);

CREATE TABLE IF NOT EXISTS wanasa.gifts (
  id bigserial PRIMARY KEY,
  from_id bigint REFERENCES wanasa.users(id) ON DELETE SET NULL,
  to_id bigint REFERENCES wanasa.users(id) ON DELETE CASCADE,
  gift text NOT NULL,
  cost integer NOT NULL,
  context text NOT NULL DEFAULT 'live',
  moment_id bigint REFERENCES wanasa.moments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gifts_moment ON wanasa.gifts (moment_id);

ALTER TABLE wanasa.moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.moment_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.moment_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE wanasa.gifts ENABLE ROW LEVEL SECURITY;

-- ===== Points (jeux, temps passé, réactions, commentaires), skins & cadres d'avatar =====
-- Les points sont la colonne existante "coins" ; tout ajout est idempotent (données existantes conservées).
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS active_minutes integer NOT NULL DEFAULT 0;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS points_earned integer NOT NULL DEFAULT 0;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS avatar_frame text;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS live_skin text;
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS skin_until timestamptz;

-- Pièces jointes de la messagerie (vocal, vidéo, musique, document) : nom, type et durée.
ALTER TABLE wanasa.media ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE wanasa.media ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE wanasa.media ADD COLUMN IF NOT EXISTS duration_ms integer;

-- Notifications Web Push hors application (un abonnement par appareil / navigateur).
CREATE TABLE IF NOT EXISTS wanasa.push_subscriptions (
  id serial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES wanasa.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON wanasa.push_subscriptions (user_id);
ALTER TABLE wanasa.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Appels vocaux / vidéo : journal d'appel dans la conversation (type, statut, durée).
ALTER TABLE wanasa.messages ADD COLUMN IF NOT EXISTS call jsonb;
-- Préférence des notifications push (null = jamais choisi, true = activées, false = désactivées par l'utilisateur).
ALTER TABLE wanasa.users ADD COLUMN IF NOT EXISTS push_enabled boolean;
