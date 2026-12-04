import { handleLikes } from "../../src/lib/likes/api.ts";
import type { LikesContext } from "../../src/lib/likes/api.ts";

export const onRequest = (context: LikesContext) => handleLikes(context);
