CREATE TABLE IF NOT EXISTS feed_posts (

  id TEXT PRIMARY KEY,

  body TEXT NOT NULL,

  created_at TEXT NOT NULL,

  images TEXT NOT NULL DEFAULT '[]',

  link TEXT,

  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS feed_posts_created_at ON feed_posts (created_at DESC, id DESC);
