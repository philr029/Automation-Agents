import "server-only";
import { cache } from "react";
import { loadDataset } from "./insights";
import { requireContext } from "./session";

/** Session + the user's full dataset, loaded once per request. */
export const getPageData = cache(async () => {
  const ctx = await requireContext();
  const data = await loadDataset(ctx.store);
  return { ctx, data, now: new Date() };
});
