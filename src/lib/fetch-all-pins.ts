const PAGE = 1000;

/**
 * Fetch all rows from a Supabase query, paging past PostgREST's 1000-row cap.
 * Pass a builder factory so each page gets a fresh query with its own .range().
 */
export async function fetchAllPaged<T = any>(
  build: () => any,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data?.length) break;
    all.push(...(data as T[]));
    if (data.length < PAGE) break;
  }
  return all;
}
