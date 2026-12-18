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
});
