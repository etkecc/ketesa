import { RaRecord } from "react-admin";
import { Mock } from "vitest";

import { RunVirtualScanOpts, runVirtualScan, SYSTEM_USERS_SCAN_CHUNK_SIZE, SystemUsersScanCacheEntry } from "./scan";

const makeRecords = (count: number, prefix = "u"): RaRecord[] =>
  Array.from({ length: count }, (_, i) => ({ id: `@${prefix}${i}:hs` }));

describe("runVirtualScan", () => {
  const chunk = SYSTEM_USERS_SCAN_CHUNK_SIZE;
  let cache: Map<string, SystemUsersScanCacheEntry>;
  let backend: RaRecord[];
  let fetchPage: Mock<RunVirtualScanOpts["fetchPage"]>;

  const scan = (page: number, perPage = 10) =>
    runVirtualScan({
      cache,
      cacheKey: "key",
      pageStart: (page - 1) * perPage,
      pageEnd: page * perPage,
      perPage,
      fetchPage,
      filterFn: () => true,
    });

  beforeEach(() => {
    cache = new Map();
    backend = makeRecords(chunk * 2);
    fetchPage = vi.fn(async (offset: number, limit: number) => {
      const records = backend.slice(offset, offset + limit);
      return { rawCount: records.length, records, serverTotal: backend.length };
    });
  });

  // With 10 per page, page 25 ends at record 250 and needs one record past the first chunk to know about page 26.
  const pastFirstChunk = chunk / 10;

  it("reuses the scan when moving on to a page not served yet", async () => {
    await scan(1);
    await scan(pastFirstChunk);

    expect(fetchPage.mock.calls.map(call => call[0])).toEqual([0, chunk]);
  });

  it("starts over when a page already served is requested again", async () => {
    await scan(1);
    backend = makeRecords(chunk * 2, "fresh");
    const result = await scan(1);

    expect(fetchPage.mock.calls.map(call => call[0])).toEqual([0, 0]);
    expect(result.data[0].id).toBe("@fresh0:hs");
  });

  it("starts over when going back to an earlier page", async () => {
    await scan(1);
    await scan(pastFirstChunk);
    await scan(1);

    expect(fetchPage.mock.calls.map(call => call[0])).toEqual([0, chunk, 0]);
  });

  it("keeps a deep page reachable after a revisit when one call cannot rebuild it", async () => {
    // P1: a refreshed page beyond one call's request budget gets reset and can never be rebuilt.
    const perPage = 50;
    // Give the backend four chunks so page 11 exists past the two-chunk budget used below.
    backend = makeRecords(chunk * 4);
    // Cap each getList call at two chunks, so a fresh scan can reach only 500 raw records.
    const scanCapped = (page: number) =>
      runVirtualScan({
        cache,
        cacheKey: "key",
        pageStart: (page - 1) * perPage,
        pageEnd: page * perPage,
        perPage,
        fetchPage,
        filterFn: () => true,
        maxRequests: 2,
      });

    // Page 1 warms the cache with one chunk of 250 records.
    await scanCapped(1);
    // Paging forward reuses the cache and extends it to 500 records.
    await scanCapped(6);
    // Page 11 starts at record 500 and forces a third chunk, reaching 750 cached records.
    const first = await scanCapped(11);
    // Requesting page 11 again simulates a refresh or returning from a user edit.
    const revisited = await scanCapped(11);

    // The first response is full, proving page 11 existed in the cached scan.
    expect(first.data).toHaveLength(50);
    // The revisit must still serve those rows, even though one fresh call cannot reach record 500.
    expect(revisited.data.map(record => record.id)).toEqual(first.data.map(record => record.id));
  });

  it("resumes a page truncated by maxRequests on the next request", async () => {
    // P2: a request stopped by maxRequests before filling its page is still marked as served.
    const perPage = 10;
    // Four chunks give the backend enough records for page 51, which starts at record 500.
    backend = makeRecords(chunk * 4);
    // Asking directly for page 51 needs 511 records to fill it and prove another page exists.
    const scanTruncatedPage = () =>
      runVirtualScan({
        cache,
        cacheKey: "key",
        pageStart: 500,
        pageEnd: 510,
        perPage,
        fetchPage,
        filterFn: () => true,
        maxRequests: 2,
      });

    // The two-chunk cap stops the scan at 500 records, one short of the 511 required.
    const truncated = await scanTruncatedPage();
    // The retry should continue from offset 500 instead of resetting and hitting the same cap.
    const resumed = await scanTruncatedPage();

    // First call returns an empty slice while the scan is capped before page 51 begins.
    expect(truncated.data).toEqual([]);
    // Second call must resume the scan and fill all ten records of page 51.
    expect(resumed.data).toHaveLength(10);
    // Record 500 proves the resumed slice starts at the requested page offset.
    expect(resumed.data[0].id).toBe("@u500:hs");
  });
});
