import {
  SELECT_ALL_PAGE_SIZE,
  SELECT_ALL_PARALLEL_PAGES,
  selectAll,
} from "./selectAll";

function makeRows(n: number, offset = 0): Array<{ id: number }> {
  return Array.from({ length: n }, (_, i) => ({ id: offset + i }));
}

describe("selectAll", () => {
  it("returns a single page when row count is under the cap", async () => {
    const fetchPage = vi.fn(async () => ({ data: makeRows(3), error: null }));
    const { data, error } = await selectAll(fetchPage);

    expect(error).toBeNull();
    expect(data).toHaveLength(3);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(0, SELECT_ALL_PAGE_SIZE - 1);
  });

  it("pages until a short page is returned", async () => {
    const fetchPage = vi.fn(async (from: number) => {
      if (from === 0) return { data: makeRows(SELECT_ALL_PAGE_SIZE, 0), error: null };
      if (from === SELECT_ALL_PAGE_SIZE)
        return { data: makeRows(SELECT_ALL_PAGE_SIZE, SELECT_ALL_PAGE_SIZE), error: null };
      return { data: makeRows(7, 2 * SELECT_ALL_PAGE_SIZE), error: null };
    });

    const { data, error } = await selectAll(fetchPage);

    expect(error).toBeNull();
    expect(data).toHaveLength(2 * SELECT_ALL_PAGE_SIZE + 7);
    expect(data[0]).toEqual({ id: 0 });
    expect(data.at(-1)).toEqual({ id: 2 * SELECT_ALL_PAGE_SIZE + 6 });
    // First page alone, then the rest as one parallel batch.
    expect(fetchPage).toHaveBeenCalledTimes(1 + SELECT_ALL_PARALLEL_PAGES);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0, SELECT_ALL_PAGE_SIZE - 1);
    expect(fetchPage).toHaveBeenNthCalledWith(
      2,
      SELECT_ALL_PAGE_SIZE,
      2 * SELECT_ALL_PAGE_SIZE - 1,
    );
    expect(fetchPage).toHaveBeenNthCalledWith(
      3,
      2 * SELECT_ALL_PAGE_SIZE,
      3 * SELECT_ALL_PAGE_SIZE - 1,
    );
  });

  it("stops on an exactly-full final page after one extra empty fetch", async () => {
    const fetchPage = vi.fn(async (from: number) => {
      if (from === 0) return { data: makeRows(SELECT_ALL_PAGE_SIZE, 0), error: null };
      return { data: [] as Array<{ id: number }>, error: null };
    });

    const { data, error } = await selectAll(fetchPage);

    expect(error).toBeNull();
    expect(data).toHaveLength(SELECT_ALL_PAGE_SIZE);
    expect(fetchPage).toHaveBeenCalledTimes(1 + SELECT_ALL_PARALLEL_PAGES);
  });

  it("treats null data as an empty terminating page", async () => {
    const fetchPage = vi.fn(async () => ({ data: null, error: null }));
    const { data, error } = await selectAll(fetchPage);

    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("returns the accumulated rows alongside the error when a page fails", async () => {
    const failure = {
      message: "boom",
      details: "",
      hint: "",
      code: "500",
      name: "PostgrestError",
    };
    const fetchPage = vi.fn(async (from: number) => {
      if (from === 0) return { data: makeRows(SELECT_ALL_PAGE_SIZE, 0), error: null };
      return { data: null, error: failure };
    });

    const { data, error } = await selectAll(fetchPage);

    expect(error).toBe(failure);
    expect(data).toHaveLength(SELECT_ALL_PAGE_SIZE);
  });

  it("fetches later pages in parallel batches and keeps page order", async () => {
    const totalPages = 2 + 2 * SELECT_ALL_PARALLEL_PAGES; // 0, batch, batch, short
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchPage = vi.fn(async (from: number) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const page = from / SELECT_ALL_PAGE_SIZE;
      // Later pages resolve first, to prove order does not depend on timing.
      await new Promise((resolve) => setTimeout(resolve, 10 - (page % 5)));
      inFlight -= 1;
      if (page < totalPages - 1) {
        return { data: makeRows(SELECT_ALL_PAGE_SIZE, from), error: null };
      }
      if (page === totalPages - 1) {
        return { data: makeRows(5, from), error: null };
      }
      return { data: [] as Array<{ id: number }>, error: null };
    });

    const { data, error } = await selectAll(fetchPage);

    expect(error).toBeNull();
    expect(data).toHaveLength((totalPages - 1) * SELECT_ALL_PAGE_SIZE + 5);
    expect(data.every((row, i) => row.id === i)).toBe(true);
    expect(maxInFlight).toBe(SELECT_ALL_PARALLEL_PAGES);
  });

  it("drops rows from pages after a failed page", async () => {
    const failure = {
      message: "boom",
      details: "",
      hint: "",
      code: "500",
      name: "PostgrestError",
    };
    const fetchPage = vi.fn(async (from: number) => {
      if (from === 2 * SELECT_ALL_PAGE_SIZE) return { data: null, error: failure };
      return { data: makeRows(SELECT_ALL_PAGE_SIZE, from), error: null };
    });

    const { data, error } = await selectAll(fetchPage);

    expect(error).toBe(failure);
    expect(data).toHaveLength(2 * SELECT_ALL_PAGE_SIZE);
  });
});
