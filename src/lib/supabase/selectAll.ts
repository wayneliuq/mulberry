import type { PostgrestError } from "@supabase/postgrest-js";

// PostgREST enforces a server-side max_rows cap (1000 by default; see
// supabase/config.toml). An unbounded .select() above that cap is silently
// truncated. Use selectAll for any query whose row count can grow without bound
// — leaderboard aggregations, round entries, settlements, etc.
export const SELECT_ALL_PAGE_SIZE = 1000;

type PageResult<TRow> = PromiseLike<{
  data: TRow[] | null;
  error: PostgrestError | null;
}>;

/**
 * Pages after the first are requested this many at a time. A query that fits
 * in one page costs one request, as before; a larger one costs one round trip
 * per batch instead of one per page. Results are identical to fetching the
 * pages one by one: rows are kept in page order and everything after the
 * first short (or failed) page is discarded.
 */
export const SELECT_ALL_PARALLEL_PAGES = 4;

export async function selectAll<TRow>(
  fetchPage: (from: number, to: number) => PageResult<TRow>,
): Promise<{ data: TRow[]; error: PostgrestError | null }> {
  const collected: TRow[] = [];
  let nextPage = 0;
  let batchSize = 1;

  while (true) {
    const pages = Array.from({ length: batchSize }, (_, i) => {
      const offset = (nextPage + i) * SELECT_ALL_PAGE_SIZE;
      return Promise.resolve(
        fetchPage(offset, offset + SELECT_ALL_PAGE_SIZE - 1),
      );
    });

    for (const page of pages) {
      const { data, error } = await page;
      if (error) {
        return { data: collected, error };
      }
      const rows = data ?? [];
      collected.push(...rows);
      if (rows.length < SELECT_ALL_PAGE_SIZE) {
        return { data: collected, error: null };
      }
    }

    nextPage += batchSize;
    batchSize = SELECT_ALL_PARALLEL_PAGES;
  }
}
