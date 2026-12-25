import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import EventOutlinedIcon from "@mui/icons-material/EventOutlined";
import GavelIcon from "@mui/icons-material/Gavel";
import PendingActionsOutlinedIcon from "@mui/icons-material/PendingActionsOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import SourceOutlinedIcon from "@mui/icons-material/SourceOutlined";
import TimerOutlinedIcon from "@mui/icons-material/TimerOutlined";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import CheckIcon from "@mui/icons-material/Check";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Link,
  Paper,
  Stack,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { alpha, useTheme, type Theme } from "@mui/material/styles";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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

const surfaceSx = (theme: Theme) => ({
  borderRadius: 3,
  border: theme.palette.mode === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
  background: theme.palette.mode === "dark" ? "rgba(255,255,255,0.03)" : "rgba(24,88,213,0.015)",
});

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
    <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
      <TimerOutlinedIcon fontSize="small" sx={{ color: "text.secondary", mt: 0.25 }} aria-hidden />
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {translate("etkecc.legal.auto_accept_at", { date: deadlineLabel })}
        </Typography>
        {expired ? (
          <>
            <Chip label={translate("etkecc.legal.auto_accept_due")} size="small" color="warning" variant="outlined" />
            <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={() => onExpireRef.current()}>
              {translate("etkecc.legal.refresh")}
            </Button>
          </>
        ) : (
          <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
            {translate("etkecc.legal.auto_accept_in", { duration: formatDuration(remainingMs, locale) })}
          </Typography>
        )}
      </Box>
    </Box>
  );
};

const SectionHeading = ({ icon, title, count }: { icon: ReactNode; title: string; count: number }) => (
  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
    <Box sx={{ display: "flex", color: "text.secondary" }}>{icon}</Box>
    <Typography variant="h5">{title}</Typography>
    <Chip label={count} size="small" variant="outlined" sx={{ fontWeight: 600 }} />
  </Stack>
);

const DocumentTitle = ({
  doc,
  hasUrl,
  fontWeight = 600,
}: {
  doc: ConsentDocument;
  hasUrl: boolean;
  fontWeight?: number;
}) => {
  if (!hasUrl) {
    return (
      <Typography variant="subtitle1" component="div" sx={{ fontWeight, wordBreak: "break-word" }}>
        {doc.name}
      </Typography>
    );
  }
  return (
    <Typography variant="subtitle1" component="div" sx={{ fontWeight, wordBreak: "break-word" }}>
      <Link href={doc.url} target="_blank" rel="noopener noreferrer" sx={{ fontWeight, wordBreak: "break-word" }}>
        {doc.name}
        <OpenInNewIcon fontSize="inherit" sx={{ ml: 0.5, verticalAlign: "middle", fontSize: "0.8em" }} aria-hidden />
      </Link>
    </Typography>
  );
};

const formatDate = (value: string | undefined, locale: string) => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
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
        <Paper elevation={0} sx={t => ({ ...surfaceSx(t), p: 4, textAlign: "center" })}>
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
          <Button
            variant="outlined"
            size="small"
            startIcon={<RefreshIcon />}
            onClick={refetchConsents}
            sx={{ mt: 1.5 }}
          >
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
        <Paper elevation={0} sx={t => ({ ...surfaceSx(t), p: { xs: 3, sm: 4 }, textAlign: "center" })}>
          <DescriptionOutlinedIcon sx={{ fontSize: 40, color: "text.disabled", mb: 1 }} aria-hidden />
          <Typography color="text.secondary">{translate("etkecc.legal.empty")}</Typography>
        </Paper>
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

  const renderPendingCard = (doc: ConsentDocument) => {
    const hasUrl = doc.url.trim() !== "";
    const autoAcceptMs = doc.auto_accept_at ? new Date(doc.auto_accept_at).getTime() : NaN;
    const hasAutoAccept = Number.isFinite(autoAcceptMs);

    return (
      <Paper
        key={`${doc.slug}-${doc.version}`}
        elevation={0}
        sx={t => ({
          ...surfaceSx(t),
          p: { xs: 2, sm: 2.5 },
          transition: "border-color 0.2s",
          "&:hover": {
            borderColor: t.palette.mode === "dark" ? "rgba(244,147,0,0.30)" : "rgba(24,88,213,0.22)",
          },
        })}
      >
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ xs: "stretch", sm: "center" }}>
          <Stack direction="row" spacing={1.5} alignItems="flex-start" sx={{ flex: 1, minWidth: 0 }}>
            <Box
              sx={t => ({
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                width: 36,
                height: 36,
                borderRadius: 2,
                color: t.palette.warning.main,
                bgcolor: alpha(t.palette.warning.main, t.palette.mode === "dark" ? 0.16 : 0.1),
              })}
            >
              <DescriptionOutlinedIcon fontSize="small" aria-hidden />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                <DocumentTitle doc={doc} hasUrl={hasUrl} />
                <Chip
                  label={translate("etkecc.legal.version", { version: doc.version })}
                  size="small"
                  variant="outlined"
                />
              </Box>
              {hasAutoAccept && (
                <Box sx={{ mt: 1 }}>
                  <AutoAcceptCountdown
                    deadline={doc.auto_accept_at as string}
                    locale={locale}
                    onExpire={refetchConsents}
                  />
                </Box>
              )}
            </Box>
          </Stack>
          <Box sx={{ flexShrink: 0 }}>
            <Button
              variant="contained"
              startIcon={<CheckIcon />}
              fullWidth={isSmall}
              onClick={() => setSelectedDocument(doc)}
            >
              {translate("etkecc.legal.accept")}
            </Button>
          </Box>
        </Stack>
      </Paper>
    );
  };

  const renderSignedRow = (doc: ConsentDocument) => {
    const hasUrl = doc.url.trim() !== "";
    const acceptedDate = formatDate(doc.accepted_at, locale);

    return (
      <Stack
        key={`${doc.slug}-${doc.version}`}
        direction="row"
        spacing={1.5}
        alignItems="flex-start"
        sx={{ px: { xs: 2, sm: 2.5 }, py: 2 }}
      >
        <Box sx={{ display: "flex", color: "success.main", mt: 0.25 }}>
          <CheckCircleOutlineIcon fontSize="small" aria-hidden />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <DocumentTitle doc={doc} hasUrl={hasUrl} />
            <Chip label={translate("etkecc.legal.version", { version: doc.version })} size="small" variant="outlined" />
          </Box>
          <Box
            sx={{
              display: "flex",
              flexDirection: { xs: "column", sm: "row" },
              alignItems: { xs: "flex-start", sm: "center" },
              gap: { xs: 0.25, sm: 2 },
              mt: 0.75,
            }}
          >
            {acceptedDate && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <EventOutlinedIcon fontSize="small" sx={{ color: "text.secondary" }} aria-hidden />
                <Typography variant="body2" color="text.secondary">
                  {`${translate("etkecc.legal.signed_at")}: ${acceptedDate}`}
                </Typography>
              </Box>
            )}
            {doc.source && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <SourceOutlinedIcon fontSize="small" sx={{ color: "text.secondary" }} aria-hidden />
                <Typography variant="body2" color="text.secondary">
                  {`${translate("etkecc.legal.source")}: ${formatSource(doc.source)}`}
                </Typography>
              </Box>
            )}
          </Box>
        </Box>
      </Stack>
    );
  };

  return (
    <Stack spacing={3} mt={3}>
      {header}
      {pending.length > 0 && (
        <Box>
          <SectionHeading
            icon={<PendingActionsOutlinedIcon aria-hidden />}
            title={translate("etkecc.legal.available_title")}
            count={pending.length}
          />
          <Stack spacing={2}>{pending.map(renderPendingCard)}</Stack>
        </Box>
      )}
      {signed.length > 0 && (
        <Box>
          <SectionHeading
            icon={<VerifiedOutlinedIcon aria-hidden />}
            title={translate("etkecc.legal.signed_title")}
            count={signed.length}
          />
          <Paper elevation={0} sx={t => ({ ...surfaceSx(t), overflow: "hidden" })}>
            {signed.map((doc, index) => (
              <Box key={`${doc.slug}-${doc.version}`}>
                {index > 0 && <Divider />}
                {renderSignedRow(doc)}
              </Box>
            ))}
          </Paper>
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
