import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UserEvent } from "@testing-library/user-event";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { AdminContext } from "react-admin";
import type { DataProvider } from "react-admin";
import { beforeEach, describe, expect, it, vi } from "vitest";

// MUI's useMediaQuery walks window.matchMedia. jsdom doesn't ship one; polyfill before render.
if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

import englishMessages from "../../i18n/en";
import type { MediaInfo } from "../../providers/types";
import { MediaLookupDialog } from "./MediaLookupDialog";

const i18nProvider = polyglotI18nProvider(() => englishMessages, "en", [{ locale: "en", name: "English" }]);

const fixture: MediaInfo = {
  media_origin: "example.org",
  media_id: "abc123",
  media_type: "image/png",
  media_length: 2048,
  upload_name: "hello%20world.png",
  created_ts: 1700000000000,
  last_access_ts: 1700000100000,
  quarantined_by: null,
  safe_from_quarantine: false,
};

const quarantinedFixture: MediaInfo = { ...fixture, quarantined_by: "@admin:example.org" };

const mockProvider = {
  getMediaInfo: vi.fn(),
  quarantineMedia: vi.fn(),
  unquarantineMedia: vi.fn(),
};

const renderDialog = (onClose = vi.fn()) => {
  const provider = mockProvider as unknown as DataProvider;
  return render(
    <AdminContext i18nProvider={i18nProvider} dataProvider={provider}>
      <MediaLookupDialog open onClose={onClose} />
    </AdminContext>
  );
};

const submitLookup = async (value: string, user: UserEvent) => {
  await user.type(screen.getByLabelText("Local media ID or full mxc:// URL"), value);
  await user.click(screen.getByRole("button", { name: "Look Up" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("home_server", "example.org");
  mockProvider.getMediaInfo.mockReset();
  mockProvider.quarantineMedia.mockReset();
  mockProvider.unquarantineMedia.mockReset();
});

describe("MediaLookupDialog", () => {
  it("looks up a bare ID using the local homeserver and shows details", async () => {
    mockProvider.getMediaInfo.mockResolvedValue(fixture);
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);

    await waitFor(() => expect(mockProvider.getMediaInfo).toHaveBeenCalledWith("example.org", "abc123"));
    expect(await screen.findByText("example.org")).toBeInTheDocument();
    expect(screen.getByText("abc123")).toBeInTheDocument();
    expect(screen.getByText("hello world.png")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    expect(screen.getByText("Not quarantined")).toBeInTheDocument();
  });

  it("parses a full mxc:// URL into origin and media ID", async () => {
    mockProvider.getMediaInfo.mockResolvedValue({ ...fixture, media_origin: "remote.example", media_id: "xyz789" });
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("mxc://remote.example/xyz789", user);

    await waitFor(() => expect(mockProvider.getMediaInfo).toHaveBeenCalledWith("remote.example", "xyz789"));
  });

  it("rejects malformed input without fetching", async () => {
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("mxc://only-origin", user);

    expect(await screen.findByText("Enter a local media ID or a full mxc:// URL")).toBeInTheDocument();
    expect(mockProvider.getMediaInfo).not.toHaveBeenCalled();
  });

  it("quarantines and unquarantines media and refreshes its state", async () => {
    mockProvider.getMediaInfo
      .mockResolvedValueOnce(fixture)
      .mockResolvedValueOnce(quarantinedFixture)
      .mockResolvedValueOnce(fixture);
    mockProvider.quarantineMedia.mockResolvedValue(undefined);
    mockProvider.unquarantineMedia.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);
    await user.click(await screen.findByRole("button", { name: "Quarantine" }));

    await waitFor(() => expect(mockProvider.quarantineMedia).toHaveBeenCalledWith("example.org", "abc123"));
    expect(await screen.findByText("Quarantined")).toBeInTheDocument();
    const unquarantineButton = await screen.findByRole("button", { name: "Unquarantine" });

    await user.click(unquarantineButton);

    await waitFor(() => expect(mockProvider.unquarantineMedia).toHaveBeenCalledWith("example.org", "abc123"));
    expect(await screen.findByText("Not quarantined")).toBeInTheDocument();
  });

  it("disables the Quarantine button for protected media", async () => {
    mockProvider.getMediaInfo.mockResolvedValue({ ...fixture, safe_from_quarantine: true });
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);

    expect(await screen.findByRole("button", { name: "Quarantine" })).toBeDisabled();
  });

  it("enables the Quarantine button when safe_from_quarantine is null", async () => {
    mockProvider.getMediaInfo.mockResolvedValue({ ...fixture, safe_from_quarantine: null });
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);

    expect(await screen.findByRole("button", { name: "Quarantine" })).toBeEnabled();
  });

  it("shows a fetch error inline and keeps the dialog open", async () => {
    mockProvider.getMediaInfo.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);

    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(screen.getByText("Look Up Media by ID")).toBeInTheDocument();
  });

  it("clears an old inline error after a failed toggle is retried successfully", async () => {
    mockProvider.getMediaInfo.mockResolvedValueOnce(fixture).mockResolvedValueOnce(quarantinedFixture);
    mockProvider.quarantineMedia.mockRejectedValueOnce(new Error("action failed")).mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderDialog();

    await submitLookup("abc123", user);
    await user.click(await screen.findByRole("button", { name: "Quarantine" }));
    expect(await screen.findByText("action failed")).toBeInTheDocument();

    await waitFor(() => expect(screen.getByRole("button", { name: "Quarantine" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Quarantine" }));

    await waitFor(() => expect(mockProvider.quarantineMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("action failed")).not.toBeInTheDocument());
    expect(await screen.findByText("Quarantined")).toBeInTheDocument();
  });

  it("discards a stale fetch result after closing and reopening the dialog", async () => {
    const { promise: deferred, resolve: resolveInfo } = Promise.withResolvers<MediaInfo>();
    mockProvider.getMediaInfo.mockReturnValue(deferred);
    const onClose = vi.fn();
    const { rerender } = renderDialog(onClose);

    fireEvent.change(screen.getByLabelText("Local media ID or full mxc:// URL"), { target: { value: "abc123" } });
    fireEvent.click(screen.getByRole("button", { name: "Look Up" }));
    expect(mockProvider.getMediaInfo).toHaveBeenCalledWith("example.org", "abc123");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();

    rerender(
      <AdminContext i18nProvider={i18nProvider} dataProvider={mockProvider as unknown as DataProvider}>
        <MediaLookupDialog open={false} onClose={onClose} />
      </AdminContext>
    );
    rerender(
      <AdminContext i18nProvider={i18nProvider} dataProvider={mockProvider as unknown as DataProvider}>
        <MediaLookupDialog open onClose={onClose} />
      </AdminContext>
    );

    await act(async () => {
      resolveInfo(fixture);
      await deferred;
    });

    expect(screen.getByLabelText("Local media ID or full mxc:// URL")).toHaveValue("");
    expect(screen.queryByText("Not quarantined")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quarantine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unquarantine" })).not.toBeInTheDocument();
  });
});
