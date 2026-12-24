import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { AdminContext } from "react-admin";
import type { DataProvider } from "react-admin";
import type * as ReactAdmin from "react-admin";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppContext } from "../../Context";
import englishMessages from "../../i18n/en";
import type { ConsentDocument, SynapseDataProvider } from "../../providers/types";
import { loadCountryLocale } from "../../utils/countries";
import { AcceptConsentDialog } from "./AcceptConsentDialog";

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("react-admin", async importOriginal => {
  const actual = await importOriginal<typeof ReactAdmin>();
  return { ...actual, useNotify: () => notify };
});

const t = englishMessages.etkecc.legal;
const i18nProvider = polyglotI18nProvider(() => englishMessages, "en", [{ locale: "en", name: "English" }]);

const doc: ConsentDocument = {
  slug: "dpa",
  name: "Example DPA",
  version: "2027-04-11",
  url: "https://etke.cc/legal/dpa",
  accepted: false,
};

type ConsentProvider = Pick<SynapseDataProvider, "acceptConsent">;

const makeProvider = (overrides: Partial<ConsentProvider> = {}): ConsentProvider => ({
  acceptConsent: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const renderDialog = (
  dataProvider: ConsentProvider,
  props: Partial<{ document: ConsentDocument | null; open: boolean; onClose: () => void; onAccepted: () => void }> = {}
) => {
  const provider = dataProvider as unknown as DataProvider;
  const onClose = props.onClose ?? vi.fn();
  const onAccepted = props.onAccepted ?? vi.fn();
  const result = render(
    <AppContext.Provider
      value={{
        restrictBaseUrl: "",
        corsCredentials: "same-origin",
        asManagedUsers: [],
        menu: [],
        etkeccAdmin: "https://admin.example/admin/hash",
      }}
    >
      <AdminContext i18nProvider={i18nProvider} dataProvider={provider}>
        <AcceptConsentDialog
          etkeccAdmin="https://admin.example/admin/hash"
          document={props.document === undefined ? doc : props.document}
          open={props.open ?? true}
          onClose={onClose}
          onAccepted={onAccepted}
        />
      </AdminContext>
    </AppContext.Provider>
  );
  return { ...result, onClose, onAccepted };
};

const acceptButton = () => screen.getByRole("button", { name: t.accept });

beforeAll(async () => {
  await loadCountryLocale("en");
});

beforeEach(() => {
  notify.mockClear();
});

describe("AcceptConsentDialog", () => {
  it("submits document and version without an entity when all company fields are empty", async () => {
    const dp = makeProvider();
    const { onAccepted } = renderDialog(dp);
    const user = userEvent.setup();

    await user.click(acceptButton());

    await waitFor(() =>
      expect(dp.acceptConsent).toHaveBeenCalledWith("https://admin.example/admin/hash", "en", {
        document: "dpa",
        version: "2027-04-11",
      })
    );
    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(t.accepted, { type: "success" });
  });

  it("requires all company fields once one is filled", async () => {
    const dp = makeProvider();
    renderDialog(dp);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(t.company_name), "Example GmbH");
    expect(screen.getByText(t.company_partial)).toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    expect(dp.acceptConsent).not.toHaveBeenCalled();
  });

  it("submits trimmed company entity with an ISO country code", async () => {
    const dp = makeProvider();
    renderDialog(dp);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(t.company_name), "  Example GmbH  ");
    await user.type(screen.getByLabelText(t.company_address), "  Musterstr. 1  ");
    await user.click(screen.getByLabelText(t.company_country, { exact: false }));
    await user.click(await screen.findByRole("option", { name: "Germany" }));
    await user.click(acceptButton());

    await waitFor(() =>
      expect(dp.acceptConsent).toHaveBeenCalledWith("https://admin.example/admin/hash", "en", {
        document: "dpa",
        version: "2027-04-11",
        entity: { name: "Example GmbH", address: "Musterstr. 1", country: "DE" },
      })
    );
  });

  it("shows the personal acceptance statement without an organisation name", () => {
    renderDialog(makeProvider());

    expect(
      screen.getByText(
        "I accept the Example DPA (version 2027-04-11) on my own behalf and confirm that I am authorised to do so."
      )
    ).toBeInTheDocument();
  });

  it("shows the company acceptance statement with an organisation name", async () => {
    renderDialog(makeProvider());
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(t.company_name), "  Acme GmbH  ");

    expect(
      screen.getByText(
        "I accept the Example DPA (version 2027-04-11) on behalf of Acme GmbH and confirm that I am authorised to do so."
      )
    ).toBeInTheDocument();
  });

  it("links the document name to its URL", () => {
    renderDialog(makeProvider());

    const link = screen.getByRole("link", { name: "Example DPA" });
    expect(link).toHaveAttribute("href", "https://etke.cc/legal/dpa");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows the server error and stays open", async () => {
    const dp = makeProvider({ acceptConsent: vi.fn().mockRejectedValue(new Error("Server rejected the acceptance")) });
    const { onAccepted, onClose } = renderDialog(dp);
    const user = userEvent.setup();

    await user.click(acceptButton());

    expect(await screen.findByText("Server rejected the acceptance")).toBeInTheDocument();
    expect(onAccepted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(acceptButton()).toBeEnabled();
  });
});
