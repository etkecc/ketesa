import AlertError from "@mui/icons-material/ErrorOutline";
import ActionCheck from "@mui/icons-material/CheckCircle";
import {
  Box,
  Button as MuiButton,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField as MuiTextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { useRef, useState } from "react";
import { useDataProvider, useLocale, useNotify, useTranslate } from "react-admin";

import { MediaInfo, SynapseDataProvider } from "../../providers/types";
import { formatBytes } from "../../utils/formatBytes";
import { decodeURLComponent } from "../../utils/safety";
import { ViewMediaButton } from "./ViewMedia";

interface MediaTarget {
  origin: string;
  mediaId: string;
}

const parseMediaTarget = (value: string, homeServer: string | null): MediaTarget | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("mxc://")) {
    const parts = trimmed.slice("mxc://".length).split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    return { origin: parts[0], mediaId: parts[1] };
  }
  if (trimmed.includes("/") || !homeServer) return null;
  return { origin: homeServer, mediaId: trimmed };
};

export const MediaLookupDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const dataProvider = useDataProvider() as SynapseDataProvider;
  const notify = useNotify();
  const translate = useTranslate();
  const locale = useLocale();
  const [input, setInput] = useState("");
  const [target, setTarget] = useState<MediaTarget | null>(null);
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const handleClose = () => {
    requestSeq.current += 1;
    setInput("");
    setTarget(null);
    setMedia(null);
    setError(null);
    setLoading(false);
    setActionLoading(false);
    onClose();
  };

  const handleFetch = async () => {
    if (loading || actionLoading) return;
    const parsed = parseMediaTarget(input, localStorage.getItem("home_server"));
    if (!parsed) {
      setTarget(null);
      setMedia(null);
      setError(translate("resources.user_media_statistics.action.media_lookup.invalid_id"));
      return;
    }
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const info = await dataProvider.getMediaInfo(parsed.origin, parsed.mediaId);
      if (seq !== requestSeq.current) return;
      if (info) {
        setTarget(parsed);
        setMedia(info);
      } else {
        setTarget(null);
        setMedia(null);
        setError("Unknown error");
        notify("resources.user_media_statistics.action.media_lookup.fetch_error", { type: "error" });
      }
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setTarget(null);
      setMedia(null);
      setError(err instanceof Error ? err.message : "Unknown error");
      notify("resources.user_media_statistics.action.media_lookup.fetch_error", { type: "error" });
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  };

  const handleToggle = async () => {
    if (actionLoading || loading || !target || !media) return;
    setError(null);
    const seq = ++requestSeq.current;
    setActionLoading(true);
    const { origin, mediaId } = target;
    const wasQuarantined = Boolean(media.quarantined_by);
    try {
      try {
        if (wasQuarantined) {
          await dataProvider.unquarantineMedia(origin, mediaId);
        } else {
          await dataProvider.quarantineMedia(origin, mediaId);
        }
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setError(err instanceof Error ? err.message : "Unknown error");
        notify("resources.user_media_statistics.action.media_lookup.toggle_failure", { type: "error" });
        return;
      }
      if (seq !== requestSeq.current) return;
      try {
        const updated = await dataProvider.getMediaInfo(origin, mediaId);
        if (seq !== requestSeq.current) return;
        if (!updated) throw new Error("Unknown error");
        setMedia(updated);
        notify("resources.user_media_statistics.action.media_lookup.toggle_success");
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setTarget(null);
        setMedia(null);
        setError(err instanceof Error ? err.message : "Unknown error");
        notify("resources.user_media_statistics.action.media_lookup.fetch_error", { type: "error" });
      }
    } finally {
      if (seq === requestSeq.current) setActionLoading(false);
    }
  };

  const detailRows = media
    ? [
        {
          label: translate("resources.user_media_statistics.action.media_lookup.media_origin"),
          value: media.media_origin,
        },
        { label: translate("resources.users_media.fields.media_id"), value: media.media_id },
        { label: translate("resources.users_media.fields.media_type"), value: media.media_type },
        { label: translate("resources.users_media.fields.media_length"), value: formatBytes(media.media_length) },
        {
          label: translate("resources.users_media.fields.upload_name"),
          value: media.upload_name ? decodeURLComponent(media.upload_name) : "-",
        },
        {
          label: translate("resources.users_media.fields.created_ts"),
          value: new Date(media.created_ts).toLocaleString(locale),
        },
        {
          label: translate("resources.users_media.fields.last_access_ts"),
          value: media.last_access_ts !== null ? new Date(media.last_access_ts).toLocaleString(locale) : "-",
        },
        {
          label: translate("resources.users_media.fields.quarantined_by"),
          value: media.quarantined_by || "-",
        },
        {
          label: translate("resources.users_media.fields.safe_from_quarantine"),
          value: translate(media.safe_from_quarantine ? "ra.boolean.true" : "ra.boolean.false", {
            _: media.safe_from_quarantine ? "Yes" : "No",
          }),
        },
        {
          label: translate("resources.user_media_statistics.action.media_lookup.status"),
          value: translate(
            media.quarantined_by
              ? "resources.user_media_statistics.action.media_lookup.quarantined"
              : "resources.user_media_statistics.action.media_lookup.not_quarantined"
          ),
        },
      ]
    : [];

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="media-lookup-dialog-title"
    >
      <DialogTitle id="media-lookup-dialog-title">
        {translate("resources.user_media_statistics.action.media_lookup.title")}
      </DialogTitle>
      <DialogContent>
        <MuiTextField
          autoFocus
          fullWidth
          label={translate("resources.user_media_statistics.action.media_lookup.input_label")}
          value={input}
          onChange={e => setInput(e.target.value)}
          sx={{ mb: 2, mt: 1 }}
          onKeyDown={e => {
            if (e.key === "Enter") handleFetch();
          }}
        />
        {loading && <CircularProgress size={24} />}
        {media && target && (
          <Box sx={{ mt: 1 }}>
            <Box sx={{ mb: 1.5 }}>
              {detailRows.map(row => (
                <Box key={row.label} sx={{ display: "flex", gap: 1, py: 0.25 }}>
                  <Typography variant="body2" color="text.secondary" sx={{ minWidth: 140 }}>
                    {row.label}
                  </Typography>
                  <Typography variant="body2" sx={{ wordBreak: "break-all" }}>
                    {row.value}
                  </Typography>
                </Box>
              ))}
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
              <ViewMediaButton
                mxcURL={`mxc://${target.origin}/${target.mediaId}`}
                label={`mxc://${target.origin}/${target.mediaId}`}
                uploadName={media.upload_name ? decodeURLComponent(media.upload_name) : target.mediaId}
                mimetype={media.media_type}
                preview={!media.quarantined_by}
              />
              {media.quarantined_by ? (
                <MuiButton onClick={handleToggle} disabled={actionLoading || loading}>
                  {translate("resources.quarantine_media.action.delete")}
                </MuiButton>
              ) : media.safe_from_quarantine ? (
                <Tooltip title={translate("resources.user_media_statistics.action.media_lookup.protected")}>
                  <span>
                    <MuiButton onClick={handleToggle} disabled>
                      {translate("resources.quarantine_media.action.create")}
                    </MuiButton>
                  </span>
                </Tooltip>
              ) : (
                <MuiButton onClick={handleToggle} disabled={actionLoading || loading}>
                  {translate("resources.quarantine_media.action.create")}
                </MuiButton>
              )}
            </Box>
          </Box>
        )}
        {error && (
          <Typography color="error" sx={{ mt: 1 }}>
            {error}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <MuiButton onClick={handleClose} startIcon={<AlertError />}>
          {translate("ra.action.cancel")}
        </MuiButton>
        <MuiButton
          onClick={handleFetch}
          disabled={!input.trim() || loading || actionLoading}
          className="ra-confirm RaConfirm-confirmPrimary"
          startIcon={<ActionCheck />}
        >
          {translate("resources.user_media_statistics.action.media_lookup.fetch")}
        </MuiButton>
      </DialogActions>
    </Dialog>
  );
};
