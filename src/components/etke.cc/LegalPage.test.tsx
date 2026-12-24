import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { AdminContext } from "react-admin";
import type { DataProvider } from "react-admin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppContext } from "../../Context";
import englishMessages from "../../i18n/en";
import type { ConsentDocument, ConsentsResponse, SynapseDataProvider } from "../../providers/types";
import LegalPage from "./LegalPage";

const t = englishMessages.etkecc.legal;
const i18nProvider = polyglotI18nProvider(() => englishMessages, "en", [{ locale: "en", name: "English" }]);
const adminUrl = "https://admin.example/admin/hash";

const testClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

type ConsentProvider = Partial<SynapseDataProvider> & Pick<SynapseDataProvider, "getConsents">;

const pendingDoc: ConsentDocument = {
  slug: "dpa",
  name: "Example DPA",
  version: "2027-04-11",
  url: "https://etke.cc/legal/dpa",
  accepted: false,
};

const signedDoc: ConsentDocument = {
  slug: "dpa",
  name: "Example DPA",
  version: "2026-04-11",
  url: "https://etke.cc/legal/dpa",
  accepted: true,
  accepted_at: "2026-12-20T10:30:00Z",
  source: "admin",
};

const renderPage = (dataProvider: ConsentProvider) =>
  render(
    <AppContext.Provider
      value={{
        restrictBaseUrl: "",
        corsCredentials: "same-origin",
        asManagedUsers: [],
        menu: [],
        etkeccAdmin: adminUrl,
      }}
    >
      <AdminContext
        i18nProvider={i18nProvider}
        dataProvider={dataProvider as unknown as DataProvider}
        queryClient={testClient}
      >
        <LegalPage />
      </AdminContext>
    </AppContext.Provider>
  );

beforeEach(() => {
  testClient.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LegalPage", () => {
  it("lists available and signed documents with source and date", async () => {
    const getConsents = vi.fn().mockResolvedValue({
      total: 2,
      documents: [signedDoc, pendingDoc],
    } satisfies ConsentsResponse);
    renderPage({ getConsents });

    expect(await screen.findByText(t.available_title)).toBeInTheDocument();
    expect(screen.getByText(t.signed_title)).toBeInTheDocument();
    expect(screen.getByText("Version 2027-04-11")).toBeInTheDocument();
    expect(screen.getByText("Version 2026-04-11")).toBeInTheDocument();
    expect(screen.getByText(`${t.source}: ${t.source_admin}`)).toBeInTheDocument();
    const formattedDate = new Date("2026-12-20T10:30:00Z").toLocaleString("en", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    expect(screen.getByText(`${t.signed_at}: ${formattedDate}`)).toBeInTheDocument();
  });

  it("refetches when an auto-accept deadline expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    const expiring: ConsentDocument = { ...pendingDoc, auto_accept_at: "2026-12-24T12:00:02Z" };
    const accepted: ConsentDocument = { ...signedDoc, version: "2027-04-11", source: "automatic" };
    const getConsents = vi
      .fn()
      .mockResolvedValueOnce({ total: 1, documents: [expiring] } satisfies ConsentsResponse)
      .mockResolvedValueOnce({ total: 1, documents: [accepted] } satisfies ConsentsResponse);
    renderPage({ getConsents });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(t.available_title)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(getConsents).toHaveBeenCalledTimes(2);
    expect(screen.getByText(t.signed_title)).toBeInTheDocument();
    expect(screen.getByText(`${t.source}: ${t.source_automatic}`)).toBeInTheDocument();
  });

  it("refetches after accepting a document", async () => {
    const accepted: ConsentDocument = { ...signedDoc, version: "2027-04-11" };
    const getConsents = vi
      .fn()
      .mockResolvedValueOnce({ total: 1, documents: [pendingDoc] } satisfies ConsentsResponse)
      .mockResolvedValueOnce({ total: 1, documents: [accepted] } satisfies ConsentsResponse);
    const acceptConsent = vi.fn().mockResolvedValue(undefined);
    renderPage({ getConsents, acceptConsent });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: t.accept }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: t.accept }));

    await waitFor(() =>
      expect(acceptConsent).toHaveBeenCalledWith(adminUrl, "en", {
        document: "dpa",
        version: "2027-04-11",
      })
    );
    await waitFor(() => expect(getConsents).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(t.signed_title)).toBeInTheDocument();
  });

  it("shows an error and retries", async () => {
    const getConsents = vi
      .fn()
      .mockRejectedValueOnce(new Error("etkecc.legal.errors.load"))
      .mockResolvedValueOnce({ total: 1, documents: [signedDoc] } satisfies ConsentsResponse);
    renderPage({ getConsents });
    const user = userEvent.setup();

    expect(await screen.findByText(t.load_error_title)).toBeInTheDocument();
    expect(screen.getByText(t.load_error_body)).toBeInTheDocument();
    expect(screen.getByText(t.errors.load)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: t.retry }));

    await waitFor(() => expect(getConsents).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(t.signed_title)).toBeInTheDocument();
  });
});
