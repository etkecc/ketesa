import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../http", () => ({ jsonClient: vi.fn() }));

import { jsonClient } from "../http";
import { getMediaInfo, quarantineMedia, unquarantineMedia } from "./synapse-actions";
import type { MediaInfo } from "../types";

const SAMPLE: MediaInfo = {
  media_origin: "remote.example",
  media_id: "a/b",
  media_type: "image/png",
  media_length: 2048,
  upload_name: "hello%20world.png",
  created_ts: 1700000000000,
  last_access_ts: 1700000100000,
  quarantined_by: null,
  safe_from_quarantine: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("base_url", "https://hs.example");
});

describe("media by ID actions", () => {
  it("getMediaInfo fetches media details with encoded origin and id", async () => {
    vi.mocked(jsonClient).mockResolvedValue({ json: { media_info: SAMPLE } } as never);

    await expect(getMediaInfo("remote.example", "a/b")).resolves.toEqual(SAMPLE);
    expect(jsonClient).toHaveBeenCalledWith("https://hs.example/_synapse/admin/v1/media/remote.example/a%2Fb");
  });

  it("quarantineMedia posts an empty object to the quarantine endpoint", async () => {
    vi.mocked(jsonClient).mockResolvedValue({ json: {} } as never);

    await expect(quarantineMedia("remote.example", "id1")).resolves.toBeUndefined();
    expect(jsonClient).toHaveBeenCalledWith(
      "https://hs.example/_synapse/admin/v1/media/quarantine/remote.example/id1",
      { method: "POST", body: "{}" }
    );
  });

  it("unquarantineMedia posts an empty object to the unquarantine endpoint", async () => {
    vi.mocked(jsonClient).mockResolvedValue({ json: {} } as never);

    await expect(unquarantineMedia("remote.example", "id1")).resolves.toBeUndefined();
    expect(jsonClient).toHaveBeenCalledWith(
      "https://hs.example/_synapse/admin/v1/media/unquarantine/remote.example/id1",
      { method: "POST", body: "{}" }
    );
  });
});
