export type LikesDatabase = {
  prepare(sql: string): LikesStatement;
};

export type LikesStatement = {
  bind(...values: unknown[]): LikesStatement;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};

export type LikesEnv = {
  FEED?: LikesDatabase;
};

export type LikeRow = {
  count?: unknown;
  mine?: unknown;
};

export type LikeCount = {
  count: number;
  liked: boolean;
};
