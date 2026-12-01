export type FeedImage = {

  key: string;

  alt: string;
  width?: number;
  height?: number;
};

export type FeedLink = {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  site?: string;
};

export type FeedPost = {
  id: string;
  body: string;

  createdAt: string;
  images: FeedImage[];
  link?: FeedLink;
};

export type FeedDatabase = {
  prepare(sql: string): FeedStatement;
};

export type FeedStatement = {
  bind(...values: unknown[]): FeedStatement;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};

export type AssetFetcher = {
  fetch(input: string | URL | Request): Promise<Response>;
};

export type FeedEnv = {

  FEED?: FeedDatabase;

  ASSETS?: AssetFetcher;
};

export const FEED_PAGE_SIZE = 20;

export const HOME_FEED_SIZE = 3;

export type FeedRow = {
  id: string;
  body: string;
  created_at: string;
  images: string;
  link: string | null;
};
