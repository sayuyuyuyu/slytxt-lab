import { handleBookmarkFeed } from "../../../src/lib/bookmarks/route.ts";
import type { PagesEnv, PagesFunction } from "../../../src/lib/bookmarks/types.ts";

export const onRequest: PagesFunction<PagesEnv> = (context) => handleBookmarkFeed(context);
