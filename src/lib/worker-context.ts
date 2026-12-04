export type WorkerContext<Env> = {
  request: Request;
  params: Record<string, string | string[]>;
  env: Env;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
};
