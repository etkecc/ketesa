import GavelIcon from "@mui/icons-material/Gavel";
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Chip,
  CircularProgress,
  Link,
  Paper,
  Stack,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Title, useLocale, useTranslate } from "react-admin";

import { useAppContext } from "../../Context";
import type { ConsentDocument } from "../../providers/types";
import { useDocTitle } from "../hooks/useDocTitle";
import { AcceptConsentDialog } from "./AcceptConsentDialog";
import { EtkeAttribution } from "./EtkeAttribution";
import { CONSENTS_QUERY_KEY, useConsents } from "./hooks/useConsents";

type Unit = "day" | "hour" | "minute" | "second";

const formatDuration = (remainingMs: number, locale: string) => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const units: { value: number; unit: Unit }[] = [
    { value: Math.floor(totalSeconds / 86400), unit: "day" },
    { value: Math.floor((totalSeconds % 86400) / 3600), unit: "hour" },
    { value: Math.floor((totalSeconds % 3600) / 60), unit: "minute" },
    { value: totalSeconds % 60, unit: "second" },
  ];
  return units
    .filter(({ value, unit }) => value !== 0 || unit === "second")
    .map(({ value, unit }) =>
      new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value)
    )
    .join(" ");
};

const AutoAcceptCountdown = ({
  deadline,
  locale,
  onExpire,
}: {
  deadline: string;
  locale: string;
  onExpire: () => void;
}) => {
  const translate = useTranslate();
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  });

  useEffect(() => {
    fired.current = false;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const remainingMs = new Date(deadline).getTime() - now;
  const expired = remainingMs <= 0;

  useEffect(() => {
    if (expired && !fired.current) {
      fired.current = true;
      onExpireRef.current();
    }
  }, [expired]);

  const deadlineLabel = new Date(deadline).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <Typography variant="body2" color="text.secondary">
        {translate("etkecc.legal.auto_accept_at", { date: deadlineLabel })}
      </Typography>
      {expired ? (
        <>
          <Typography variant="body2">{translate("etkecc.legal.auto_accept_due")}</Typography>
          <Button size="small" variant="outlined" onClick={() => onExpireRef.current()}>
            {translate("etkecc.legal.refresh")}
          </Button>
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {translate("etkecc.legal.auto_accept_in", { duration: formatDuration(remainingMs, locale) })}
        </Typography>
      )}
    </Box>
  );
};

const LegalPage = () => {
  const { etkeccAdmin } = useAppContext();
  const translate = useTranslate();
  const locale = useLocale();
  const theme = useTheme();
  const isSmall = useMediaQuery(theme.breakpoints.down("sm"));
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useConsents(Boolean(etkeccAdmin));
  const [selectedDocument, setSelectedDocument] = useState<ConsentDocument | null>(null);

  useDocTitle(translate("etkecc.legal.name"));

  const refetchConsents = useCallback(() => {
    void refetch();
  }, [refetch]);
  const handleAccepted = useCallback(() => {
    setSelectedDocument(null);
    void queryClient.invalidateQueries({ queryKey: [CONSENTS_QUERY_KEY] });
  }, [queryClient]);

  const header = (
    <>
      <Title title={translate("etkecc.legal.name")} />
      <Box>
        <Typography variant="h4">
          <GavelIcon sx={{ verticalAlign: "middle", mr: 1 }} /> {translate("etkecc.legal.name")}
        </Typography>
        <EtkeAttribution>
          <Typography variant="body1">{translate("etkecc.legal.description")}</Typography>
        </EtkeAttribution>
      </Box>
    </>
  );

  if (isLoading) {
    return (
      <Stack spacing={3} mt={3}>
        {header}
        <Paper
          elevation={0}
          sx={{
            p: 4,
            borderRadius: 3,
            textAlign: "center",
            border: theme.palette.mode === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
          }}
        >
          <CircularProgress size={32} sx={{ mb: 2 }} />
          <Typography color="text.secondary">{translate("etkecc.legal.loading")}</Typography>
        </Paper>
      </Stack>
    );
  }

  if (isError) {
    const rawMessage = error instanceof Error ? error.message : "";
    const errorText = rawMessage
      ? rawMessage.startsWith("etkecc.")
        ? translate(rawMessage)
        : rawMessage
      : translate("etkecc.legal.errors.load");
    return (
      <Stack spacing={3} mt={3}>
        {header}
        <Alert severity="error" sx={{ borderRadius: 3 }}>
          <AlertTitle>{translate("etkecc.legal.load_error_title")}</AlertTitle>
          {translate("etkecc.legal.load_error_body")}
          <Typography variant="body2" sx={{ mt: 1, opacity: 0.8 }}>
            {errorText}
          </Typography>
          <Button variant="outlined" size="small" onClick={refetchConsents} sx={{ mt: 1 }}>
            {translate("etkecc.legal.retry")}
          </Button>
        </Alert>
      </Stack>
    );
  }

  const documents = data?.documents ?? [];
  if (documents.length === 0) {
    return (
      <Stack spacing={3} mt={3}>
        {header}
        <Typography variant="body1">{translate("etkecc.legal.empty")}</Typography>
      </Stack>
    );
  }

  const pending = documents.filter(doc => !doc.accepted);
  const signed = documents.filter(doc => doc.accepted);

  const formatSource = (source: string) => {
    switch (source) {
      case "order":
        return translate("etkecc.legal.source_order");
      case "admin":
        return translate("etkecc.legal.source_admin");
      case "automatic":
        return translate("etkecc.legal.source_automatic");
      default:
        return source;
    }
  };

  const renderCard = (doc: ConsentDocument) => {
    const hasUrl = doc.url.trim() !== "";
    const acceptedMs = doc.accepted_at ? new Date(doc.accepted_at).getTime() : NaN;
    const acceptedDate = Number.isFinite(acceptedMs)
      ? new Date(acceptedMs).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
      : null;
    const autoAcceptMs = doc.auto_accept_at ? new Date(doc.auto_accept_at).getTime() : NaN;
    const hasAutoAccept = Number.isFinite(autoAcceptMs);

    return (
      <Paper
        key={`${doc.slug}-${doc.version}-${doc.accepted}`}
        elevation={0}
        sx={{
          p: 2,
          borderRadius: 2,
          border: theme.palette.mode === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
        }}
      >
        <Stack spacing={1.5}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <Typography variant="subtitle1" component="div">
              {hasUrl ? (
                <Link href={doc.url} target="_blank" rel="noopener noreferrer">
                  {doc.name}
                </Link>
              ) : (
                doc.name
              )}
            </Typography>
            <Chip label={translate("etkecc.legal.version", { version: doc.version })} size="small" />
          </Box>
          {doc.accepted ? (
            <>
              {acceptedDate && (
                <Typography variant="body2" color="text.secondary">
                  {translate("etkecc.legal.signed_at")}: {acceptedDate}
                </Typography>
              )}
              {doc.source && (
                <Typography variant="body2" color="text.secondary">
                  {translate("etkecc.legal.source")}: {formatSource(doc.source)}
                </Typography>
              )}
            </>
          ) : (
            <>
              {hasAutoAccept ? (
                <AutoAcceptCountdown
                  deadline={doc.auto_accept_at as string}
                  locale={locale}
                  onExpire={refetchConsents}
                />
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {translate("etkecc.legal.auto_accept_off")}
                </Typography>
              )}
              <Box>
                <Button variant="contained" size="small" fullWidth={isSmall} onClick={() => setSelectedDocument(doc)}>
                  {translate("etkecc.legal.accept")}
                </Button>
              </Box>
            </>
          )}
        </Stack>
      </Paper>
    );
  };

  return (
    <Stack spacing={3} mt={3}>
      {header}
      {pending.length > 0 && (
        <Box>
          <Typography variant="h5" sx={{ mb: 2 }}>
            {translate("etkecc.legal.available_title")}
          </Typography>
          <Stack spacing={2}>{pending.map(renderCard)}</Stack>
        </Box>
      )}
      {signed.length > 0 && (
        <Box>
          <Typography variant="h5" sx={{ mb: 2 }}>
            {translate("etkecc.legal.signed_title")}
          </Typography>
          <Stack spacing={2}>{signed.map(renderCard)}</Stack>
        </Box>
      )}
      {etkeccAdmin && (
        <AcceptConsentDialog
          etkeccAdmin={etkeccAdmin}
          document={selectedDocument}
          open={Boolean(selectedDocument)}
          onClose={() => setSelectedDocument(null)}
          onAccepted={handleAccepted}
        />
      )}
    </Stack>
  );
};

export default LegalPage;
