export type BookmarkAuthor = {
  id: string;
  username: string;
  name: string;

  avatar?: string;
};

export type BookmarkMedia = {
  kind: "photo" | "video" | "gif";

  image?: string;

  videoUrl?: string;
  width?: number;
  height?: number;

  alt?: string;
};

export type BookmarkItem = {
  id: string;
  text: string;
  createdAt: string;
  url: string;
  author: BookmarkAuthor;

  media?: BookmarkMedia[];
};

export type BookmarkErrorKind = "auth" | "temporary";

export type BookmarkSnapshot = {

  updatedAt: string;

  attemptedAt: string;
  items: BookmarkItem[];

  error?: string;

  errorKind?: BookmarkErrorKind;
};

export type TokenSet = {
  refreshToken: string;
  accessToken: string;
  expiresAt: number;
  userId: string;
};

export type KeyValueStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

export type PagesEnv = {
  BOOKMARKS: KeyValueStore;
  BOOKMARKS_SECRET?: string;
  BOOKMARKS_ADMIN_TOKEN?: string;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
};

export type PagesContext<Env> = {
  request: Request;
  params: Record<string, string | string[]>;
  env: Env;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
};

export type PagesFunction<Env> = (context: PagesContext<Env>) => Response | Promise<Response>;
