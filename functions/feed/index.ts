import { handleFeedPage } from "../../src/lib/feed/page.ts";
import type { PagesFunction } from "../../src/lib/feed/page.ts";
import type { FeedEnv } from "../../src/lib/feed/types.ts";

export const onRequest: PagesFunction<FeedEnv> = (context) => handleFeedPage(context);
