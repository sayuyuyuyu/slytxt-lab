export type WorkerContext<Env> = {
  request: Request;
  params: Record<string, string | string[]>;
  env: Env;
};
