import { useQuery } from "@tanstack/react-query";
import { useDataProvider, useLocale } from "react-admin";

import { useAppContext } from "../../../Context";
import type { SynapseDataProvider } from "../../../providers/types";

export const CONSENTS_QUERY_KEY = "consents";

export const useConsents = (enabled = true) => {
  const { etkeccAdmin } = useAppContext();
  const dataProvider = useDataProvider() as SynapseDataProvider;
  const locale = useLocale();
  return useQuery({
    queryKey: [CONSENTS_QUERY_KEY, etkeccAdmin, locale],
    queryFn: () => dataProvider.getConsents(etkeccAdmin as string, locale),
    enabled: enabled && Boolean(etkeccAdmin),
  });
};
