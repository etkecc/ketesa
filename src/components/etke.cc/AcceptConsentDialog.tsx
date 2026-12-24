import {
  Alert,
  Autocomplete,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  Link,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import DialogTitle from "@mui/material/DialogTitle";
import { useTheme } from "@mui/material/styles";
import { useEffect, useMemo, useState } from "react";
import { useDataProvider, useLocale, useNotify, useTranslate } from "react-admin";

import type { ConsentAccept, ConsentDocument, SynapseDataProvider } from "../../providers/types";
import { countryCodes, countryName } from "../../utils/countries";
import createLogger from "../../utils/logger";

const log = createLogger("accept-consent");

export const AcceptConsentDialog = ({
  etkeccAdmin,
  document,
  open,
  onClose,
  onAccepted,
}: {
  etkeccAdmin: string;
  document: ConsentDocument | null;
  open: boolean;
  onClose: () => void;
  onAccepted: () => void;
}) => {
  const dataProvider = useDataProvider() as SynapseDataProvider;
  const locale = useLocale();
  const notify = useNotify();
  const translate = useTranslate();
  const theme = useTheme();
  const isSmall = useMediaQuery(theme.breakpoints.down("sm"));

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [country, setCountry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setAddress("");
    setCountry("");
    setError(null);
    setSubmitting(false);
  }, [open]);

  const countries = useMemo(
    () => [...countryCodes].sort((a, b) => countryName(a, locale).localeCompare(countryName(b, locale), locale)),
    [locale]
  );

  if (!document) {
    return null;
  }

  const started = [name, address, country].some(value => value.trim() !== "");
  const complete = [name, address, country].every(value => value.trim() !== "");
  const partial = started && !complete;
  const canSubmit = !partial && !submitting;
  const hasUrl = document.url.trim() !== "";

  const statement =
    name.trim() !== ""
      ? translate("etkecc.legal.accept_statement_company", {
          name: document.name,
          version: document.version,
          entity: name.trim(),
        })
      : translate("etkecc.legal.accept_statement_personal", {
          name: document.name,
          version: document.version,
        });

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    const body: ConsentAccept = { document: document.slug, version: document.version };
    if (complete) {
      body.entity = { name: name.trim(), address: address.trim(), country: country.trim() };
    }
    try {
      await dataProvider.acceptConsent(etkeccAdmin, locale, body);
      onAccepted();
      notify(translate("etkecc.legal.accepted"), { type: "success" });
    } catch (err) {
      log.error("failed to accept consent", { error: err });
      const message = err instanceof Error ? err.message : "";
      setError(message || "etkecc.legal.errors.sign");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={handleClose} fullScreen={isSmall} fullWidth maxWidth="sm">
      <DialogTitle>{translate("etkecc.legal.accept_title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="h6" component="div">
            {hasUrl ? (
              <Link href={document.url} target="_blank" rel="noopener noreferrer">
                {document.name}
              </Link>
            ) : (
              document.name
            )}
          </Typography>
          <DialogContentText>{statement}</DialogContentText>
          {error && <Alert severity="error">{error.startsWith("etkecc.") ? translate(error) : error}</Alert>}
          <Typography variant="subtitle1">{translate("etkecc.legal.company_title")}</Typography>
          <DialogContentText>{translate("etkecc.legal.company_description")}</DialogContentText>
          <TextField
            label={translate("etkecc.legal.company_name")}
            value={name}
            onChange={event => setName(event.target.value)}
            fullWidth
            disabled={submitting}
          />
          <TextField
            label={translate("etkecc.legal.company_address")}
            value={address}
            onChange={event => setAddress(event.target.value)}
            fullWidth
            disabled={submitting}
          />
          <Autocomplete
            fullWidth
            options={countries}
            value={country || null}
            onChange={(_event, code) => setCountry(code ?? "")}
            getOptionLabel={code => countryName(code, locale)}
            filterOptions={(codes, state) => {
              const query = state.inputValue.trim().toLowerCase();
              if (!query) return codes;
              return codes.filter(
                code => code.toLowerCase().startsWith(query) || countryName(code, locale).toLowerCase().includes(query)
              );
            }}
            isOptionEqualToValue={(option, value) => option === value}
            renderInput={params => <TextField {...params} label={translate("etkecc.legal.company_country")} />}
            disabled={submitting}
          />
          {partial && <Alert severity="warning">{translate("etkecc.legal.company_partial")}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={submitting}>
          {translate("etkecc.legal.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={handleSubmit}
          disabled={!canSubmit}
          startIcon={submitting ? <CircularProgress size={16} /> : undefined}
        >
          {translate(submitting ? "etkecc.legal.accepting" : "etkecc.legal.accept")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
