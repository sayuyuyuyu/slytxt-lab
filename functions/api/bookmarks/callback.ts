import { handleCallback } from "../../../src/lib/bookmarks/oauth-routes.ts";
import type { PagesEnv, PagesFunction } from "../../../src/lib/bookmarks/types.ts";

export const onRequest: PagesFunction<PagesEnv> = (context) => handleCallback(context);
