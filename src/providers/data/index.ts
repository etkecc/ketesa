import { HttpError, Identifier, PaginationPayload, RaRecord, SortPayload } from "react-admin";

import { jsonClient } from "../http";
import {
  getMASBaseUrl,
  getMASNextPageCursor,
  buildMASCursorKey,
  getMASCursor,
  setMASCursor,
  filterUndefined,
  revokeRegistrationToken,
  isMAS,
  mapMASUserListFilterToSynapse,
} from "./mas-utils";
import {
  getMASRegistrationTokensResource,
  getMASUsersResource,
  getMASUsersAsMainResource,
  getMASUserEmailsResource,
  getMASCompatSessionsResource,
  getMASAuth2SessionsResource,
  getMASPersonalSessionsResource,
  getMASUserSessionsResource,
  getMASUpstreamOAuthLinksResource,
  getMASUpstreamOAuthProvidersResource,
} from "./mas";
import {
  masLockUser,
  masDeactivateUser,
  masSetAdmin,
  masSetPassword,
  masFinishSession,
  masRevokePersonalSession,
  masRegeneratePersonalSession,
  masFinishUserSession,
  getMASPolicyData,
  setMASPolicyData,
} from "./mas-actions";
import { synapseResourceMap, synapseRegistrationTokensResource } from "./synapse";
import {
  deleteMedia,
  purgeRemoteMedia,
  getFeatures,
  updateFeatures,
  getRateLimits,
  setRateLimits,
  getSentInviteCount,
  getCumulativeJoinedRoomCount,
  getAccountData,
  checkUsernameAvailability,
  blockRoom,
  deleteDevices,
  getRoomBlockStatus,
  joinUserToRoom,
  makeRoomAdmin,
  deleteUserMedia,
  deleteRoomMedia,
  quarantineRoomMedia,
  quarantineUserMedia,
  purgeHistory,
  getPurgeHistoryStatus,
  deleteRoom,
  getRoomDeleteStatus,
  suspendUser,
  shadowBanUser,
  resetPassword,
  loginAsUser,
  eraseUser,
  renewAccountValidity,
  allowCrossSigningReplacement,
  findUserByThreepid,
  findUserByAuthProvider,
  getEventByTimestamp,
  getEventContext,
  getRoomMessages,
  getRoomHierarchy,
  getAdminClientConfig,
  setAdminClientConfig,
  redactUserEvents,
  getRedactStatus,
  fetchEvent,
  getMediaInfo,
  quarantineMedia,
  unquarantineMedia,
} from "./synapse-actions";
import { uploadMedia } from "../matrix";
import { CACHED_MANY_REF, resourceMap } from "../../resourceMap";
import { etkeProviderMethods } from "./etke";
import { SynapseDataProvider } from "../types";
import { isSystemUser, getLocalpart } from "../../utils/mxid";
import {
  systemUsersScanCache,
  reverseSearchScanCache,
  buildScanCacheKey,
  setScanNotifier,
  runVirtualScan,
} from "./scan";
import { wrapWithLifecycle } from "./lifecycle";
import createLogger from "../../utils/logger";

export { clearSystemUsersScanCache, clearReverseSearchScanCache, clearMASFilterScanCache } from "./scan";

// Initializes flag-dependent resources into resourceMap; reads the cached MAS flag synchronously, no HTTP calls.
export const initResources = () => {
  if (isMAS()) {
    resourceMap.registration_tokens = getMASRegistrationTokensResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).users = getMASUsersAsMainResource(); // Synapse tabs still work because id = @user:homeserver
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_users = getMASUsersResource(); // ULID ids, for ReferenceInput in user-email create
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_user_emails = getMASUserEmailsResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_compat_sessions = getMASCompatSessionsResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_oauth2_sessions = getMASAuth2SessionsResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_personal_sessions = getMASPersonalSessionsResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_user_sessions = getMASUserSessionsResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_upstream_oauth_links = getMASUpstreamOAuthLinksResource();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).mas_upstream_oauth_providers = getMASUpstreamOAuthProvidersResource();
  } else {
    resourceMap.registration_tokens = synapseRegistrationTokensResource;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (resourceMap as any).users = synapseResourceMap.users; // Restore Synapse users resource
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_users;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_user_emails;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_compat_sessions;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_oauth2_sessions;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_personal_sessions;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_user_sessions;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_upstream_oauth_links;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (resourceMap as any).mas_upstream_oauth_providers;
  }
};

// Initialize on module load to handle page refresh when already logged in
if (localStorage.getItem("access_token")) {
  initResources();
}

const resolveResource = (resource: string) => {
  const homeserver = localStorage.getItem("base_url");
  if (!homeserver) throw Error("Homeserver not set");
  if (!(resource in resourceMap)) throw Error(`Resource ${resource} not found`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = resourceMap[resource as keyof typeof resourceMap] as any;
  const baseUrl = res.isMAS ? getMASBaseUrl() : homeserver;
  return { res, baseUrl, homeserver };
};

export const setDataProviderNotifier = (fn: (key: string) => void) => {
  setScanNotifier(fn);
};

/* eslint-disable  @typescript-eslint/no-explicit-any */
function filterNullValues(key: string, value: any) {
  // Filters out null properties, except user_type: resetting it from the user form requires null.
  if (value === null && key !== "user_type") {
    return undefined;
  }
  return value;
}

function getSearchOrder(order: "ASC" | "DESC") {
  if (order === "DESC") {
    return "b";
  } else {
    return "f";
  }
}

const buildSynapseListQuery = (
  params: {
    user_id: unknown;
    target_user_id: unknown;
    search_term: unknown;
    name: unknown;
    destination: unknown;
    guests: unknown;
    deactivated: unknown;
    locked: unknown;
    admins: unknown;
    suspended: unknown;
    shadow_banned: unknown;
    valid: unknown;
    public_rooms: unknown;
    empty_rooms: unknown;
    action_name: unknown;
    resource_id: unknown;
    status: unknown;
    max_timestamp: unknown;
  },
  from: number,
  limit: number,
  field: string,
  order: "ASC" | "DESC"
) => ({
  from,
  limit,
  user_id: params.user_id,
  target_user_id: params.target_user_id,
  search_term: params.search_term,
  name: params.name,
  destination: params.destination,
  guests: isMAS() ? false : params.guests,
  deactivated: params.deactivated,
  locked: params.locked,
  admins: params.admins,
  suspended: params.suspended,
  shadow_banned: params.shadow_banned,
  valid: params.valid,
  order_by: field === "creation_ts_ms" ? "creation_ts" : field,
  dir: getSearchOrder(order),
  public_rooms: params.public_rooms,
  empty_rooms: params.empty_rooms,
  action_name: params.action_name,
  resource_id: params.resource_id,
  status: params.status,
  max_timestamp: params.max_timestamp,
});

const log = createLogger("data");

const baseDataProvider: SynapseDataProvider = {
  getList: async (resource, params) => {
    const { res, baseUrl } = resolveResource(resource);

    const {
      user_id,
      target_user_id,
      name,
      guests,
      deactivated,
      locked,
      admins,
      suspended,
      shadow_banned,
      search_term,
      destination,
      valid,
      public_rooms,
      empty_rooms,
      action_name,
      resource_id,
      status,
      max_timestamp,
      system_users,
    } = params.filter;

    const { page, perPage } = params.pagination as PaginationPayload;
    log.debug("getList", resource, { page, perPage, filter: params.filter });
    const { field, order } = params.sort as SortPayload;
    const from = (page - 1) * perPage;

    // Shared filter param object; avoids repeating 16 keys across multiple buildSynapseListQuery calls.
    const synapseFilterParams = {
      user_id,
      target_user_id,
      search_term,
      name,
      destination,
      guests,
      deactivated,
      locked,
      admins,
      suspended,
      shadow_banned,
      valid,
      public_rooms,
      empty_rooms,
      action_name,
      resource_id,
      status,
      max_timestamp,
    };

    // Determine reverse search flag before res.getList delegation
    const isReverseSearch = resource === "users" && typeof name === "string" && name.startsWith("!");

    // Allows a resource to override getList (e.g. MAS Synapse-first sort); skipped for reverse search/scan.
    if (!isReverseSearch && system_users == null && res.getList) {
      const result = await res.getList({
        pagination: params.pagination as PaginationPayload,
        sort: params.sort as SortPayload,
        filter: params.filter,
      });
      if (result !== null) return result;
    }

    // Build query based on API type
    let query: Record<string, any>;
    if (res.isMAS) {
      const cursorKey = buildMASCursorKey(resource, perPage, params.filter);
      const pageAfter = page > 1 ? getMASCursor(cursorKey, page) : undefined;
      query = res.buildListQuery(perPage, pageAfter, params.filter);
    } else {
      // Synapse API
      query = buildSynapseListQuery(synapseFilterParams, from, perPage, field, order);
    }

    // Client-side post-filter for system (appservice-managed) users
    const shouldFilterSystemUsers = resource === "users" && system_users !== undefined && system_users !== null;
    if (shouldFilterSystemUsers) {
      const wantSystem = system_users === true || system_users === "true";
      // MAS mode: scan Synapse v3 directly (same endpoint as reverse search)
      const synapseBaseUrl = res.isMAS ? localStorage.getItem("base_url") || "" : String(baseUrl);
      const endpoint_url = res.isMAS
        ? `${synapseBaseUrl}/_synapse/admin/v3/users`
        : baseUrl + (res.listPath || res.path);
      const scanMap = res.isMAS ? synapseResourceMap.users.map : res.map;
      const scanDataKey = res.isMAS ? synapseResourceMap.users.data : res.data;
      const scanTotal = res.isMAS ? synapseResourceMap.users.total : res.total;
      const pageStart = from;
      const pageEnd = pageStart + perPage;

      const scanFilterParams = res.isMAS
        ? { ...synapseFilterParams, guests: false, ...mapMASUserListFilterToSynapse(params.filter) }
        : synapseFilterParams;
      const scanQuery = buildSynapseListQuery(scanFilterParams, 0, 0, field, order);
      const cacheKey = buildScanCacheKey({
        resource,
        baseUrl: synapseBaseUrl,
        query: filterUndefined(scanQuery),
        field,
        order,
        wantSystem,
      });

      return runVirtualScan({
        cache: systemUsersScanCache,
        cacheKey,
        pageStart,
        pageEnd,
        perPage,
        fetchPage: async (offset, limit) => {
          const pagedQuery = buildSynapseListQuery(scanFilterParams, offset, limit, field, order);
          const pagedUrl = `${endpoint_url}?${new URLSearchParams(filterUndefined(pagedQuery)).toString()}`;
          const { json } = await jsonClient(pagedUrl);
          const rawData = json[scanDataKey] || [];
          const records = await Promise.all(rawData.map(scanMap));
          return { rawCount: rawData.length, records, serverTotal: scanTotal(json) };
        },
        filterFn: record =>
          (params.filter.status !== "locked" || !!record.locked) && isSystemUser(record.id) === wantSystem,
        notifyKey: "resources.users.action.system_users_scan_in_progress",
        enrichList: res.enrichList,
      });
    }

    if (isReverseSearch) {
      // Each "!" starts a new exclusion term, so "!telegram !signal" drops users matching either.
      const excludeTerms = name
        .toLowerCase()
        .split("!")
        .map(term => term.trim())
        .filter(Boolean);
      // MAS mode: scan Synapse v3 directly (getMASUsersAsMainResource is Synapse-first)
      const synapseBaseUrl = res.isMAS ? localStorage.getItem("base_url") || "" : String(baseUrl);
      const scanEndpoint = res.isMAS
        ? `${synapseBaseUrl}/_synapse/admin/v3/users`
        : synapseBaseUrl + (res.listPath || res.path);

      // Use Synapse user map/data/total; both modes scan the same Synapse v3 API
      const scanMap = synapseResourceMap.users.map;
      const scanDataKey = synapseResourceMap.users.data;
      const scanTotal = synapseResourceMap.users.total;

      const pageStart = from;
      const pageEnd = pageStart + perPage;

      // Reverse search excludes the name filter and overrides guests for MAS mode.
      const reverseSearchFilterParams = res.isMAS
        ? { ...synapseFilterParams, name: undefined, guests: false, ...mapMASUserListFilterToSynapse(params.filter) }
        : { ...synapseFilterParams, name: undefined };
      const scanQuery = buildSynapseListQuery(reverseSearchFilterParams, 0, 0, field, order);
      const cacheKey = buildScanCacheKey({
        resource,
        baseUrl: synapseBaseUrl,
        query: filterUndefined(scanQuery),
        field,
        order,
        excludeTerms,
      });

      return runVirtualScan({
        cache: reverseSearchScanCache,
        cacheKey,
        pageStart,
        pageEnd,
        perPage,
        fetchPage: async (offset, limit) => {
          const pagedQuery = buildSynapseListQuery(reverseSearchFilterParams, offset, limit, field, order);
          const pagedUrl = `${scanEndpoint}?${new URLSearchParams(filterUndefined(pagedQuery)).toString()}`;
          const { json } = await jsonClient(pagedUrl);
          const rawData = json[scanDataKey] || [];
          const records = await Promise.all(rawData.map(scanMap));
          return { rawCount: rawData.length, records, serverTotal: scanTotal(json) };
        },
        filterFn: record => {
          if (params.filter.status === "locked" && !record.locked) return false;
          const localpartLower = String(getLocalpart(record.id || "")).toLowerCase();
          const displayLower = String(record.displayname || "").toLowerCase();
          return !excludeTerms.some(term => localpartLower.includes(term) || displayLower.includes(term));
        },
        notifyKey: "resources.users.action.reverse_search_scan_in_progress",
        maxRequests: 100,
        enrichList: res.enrichList,
      });
    }

    const endpoint_url = baseUrl + (res.listPath || res.path);
    const url = res.noQueryParams
      ? endpoint_url
      : `${endpoint_url}?${new URLSearchParams(filterUndefined(query)).toString()}`;

    let json: Record<string, any>;
    try {
      ({ json } = await jsonClient(url));
    } catch (error) {
      // Maps known server errors (e.g. the 500 database_room_statistics returns pre-populate) to an empty result.
      if (res.ignoredErrors?.includes((error as any)?.status)) {
        return { data: [], total: 0 };
      }
      throw error;
    }
    let formattedData = json[res.data].map(res.map);

    if (res.isMAS) {
      const cursorKey = buildMASCursorKey(resource, perPage, params.filter);
      const nextCursor = getMASNextPageCursor(json);
      if (nextCursor) {
        setMASCursor(cursorKey, page + 1, nextCursor);
      }
    }

    if (res.enrichList) {
      formattedData = await res.enrichList(formattedData);
    }

    return {
      data: formattedData,
      total: res.total(json),
    };
  },

  getOne: async (resource, params) => {
    log.debug("getOne", resource, params.id);
    const { res, baseUrl } = resolveResource(resource);

    // Allow resource configs to provide a custom async getOne (e.g. MAS users by Matrix ID)
    if (res.getOne) {
      const data = await res.getOne(params);
      return { data };
    }

    const endpoint_url = baseUrl + res.path;
    const { json } = await jsonClient(`${endpoint_url}/${encodeURIComponent(params.id)}`);
    return { data: res.map(json) };
  },

  getMany: async (resource, params) => {
    log.debug("getMany", resource, `${params.ids.length} ids`);
    const { res, baseUrl } = resolveResource(resource);
    const homeserver = localStorage.getItem("home_server");

    // Delegates to a custom getOne when the resource has one (e.g. MAS users, keyed by ULID not Matrix ID).
    if (res.getOne) {
      const data = await Promise.all(
        params.ids.map(async id => {
          // external/federated users are not on this homeserver; return stub as in Synapse path
          if (homeserver && resource === "users" && !(id as string).endsWith(homeserver)) {
            return { id, name: id } as RaRecord;
          }
          try {
            return (await res.getOne({ id })) as RaRecord;
          } catch {
            return { id } as RaRecord;
          }
        })
      );
      return { data, total: data.length };
    }

    const endpoint_url = baseUrl + res.path;
    const data = await Promise.all(
      params.ids.map(async id => {
        // Federated/external users bypass res.map so it can't set boolean fields like is_guest on fake data.
        if (homeserver && resource === "users" && !(id as string).endsWith(homeserver)) {
          return { id, name: id } as RaRecord;
        }
        try {
          const { json } = await jsonClient(`${endpoint_url}/${encodeURIComponent(id)}`);
          return (await Promise.resolve(res.map(json))) as RaRecord;
        } catch (error) {
          // Handles a deleted room still referenced in joined_rooms by returning minimal stub data.
          if (error instanceof HttpError && error.status === 404) {
            const json = resource === "rooms" ? { room_id: id, name: id } : { id };
            return (await Promise.resolve(res.map(json))) as RaRecord;
          }
          throw error;
        }
      })
    );
    return { data: data as any[], total: data.length };
  },

  getManyReference: async (resource, params) => {
    log.debug("getManyReference", resource, `ref=${params.id}`);
    const { res, homeserver } = resolveResource(resource);
    const { page, perPage } = params.pagination;
    const { field, order } = params.sort;
    const from = (page - 1) * perPage;
    const query = {
      from: from,
      limit: perPage,
      order_by: field,
      dir: getSearchOrder(order),
    };

    const ref = res.reference(params.id);

    const endpoint_url = `${homeserver}${ref.endpoint}?${new URLSearchParams(filterUndefined(query)).toString()}`;
    const CACHE_KEY = ref.endpoint;
    let jsonData: any[];
    let total: number;

    if (CACHED_MANY_REF[CACHE_KEY]) {
      let allData: any[] = CACHED_MANY_REF[CACHE_KEY]["data"];
      // Apply localOnly filter for room_members: exclude federated users
      if (resource === "room_members" && params.filter?.localOnly) {
        const hs = localStorage.getItem("home_server") || "";
        allData = allData.filter((m: any) => String(m).endsWith(`:${hs}`));
      }
      total = allData.length;
      const safeFrom = from < total ? from : 0;
      jsonData = allData.slice(safeFrom, safeFrom + perPage);
    } else {
      const { json } = await jsonClient(endpoint_url);
      jsonData = json[res.data];

      // memberships endpoint needs special handling
      if (resource === "memberships") {
        jsonData = Object.entries(jsonData).map(([room_id, membership]) => ({
          id: room_id,
          membership: membership,
        }));
      }

      total = res.total(json);

      // only cache if the endpoint returned all data (no server-side pagination)
      if (jsonData.length >= total) {
        CACHED_MANY_REF[CACHE_KEY] = { data: jsonData, total: total };
        // Apply localOnly filter for room_members: exclude federated users
        if (resource === "room_members" && params.filter?.localOnly) {
          const hs = localStorage.getItem("home_server") || "";
          jsonData = jsonData.filter((m: any) => String(m).endsWith(`:${hs}`));
        }
        total = jsonData.length;
        const safeFrom = from < total ? from : 0;
        jsonData = jsonData.slice(safeFrom, safeFrom + perPage);
      }
    }

    return {
      data: jsonData.map(res.map),
      total: total,
    };
  },

  update: async (resource, params) => {
    log.debug("update", resource, params.id);
    // Erase already ran in lifecycle beforeUpdate; skip the profile PUT (it would recreate the erased user).
    if (resource === "users" && params.meta?.userErased) {
      return { data: { ...params.previousData, ...params.data, id: params.id, deactivated: true, erased: true } };
    }
    const { res, baseUrl } = resolveResource(resource);
    const endpoint_url = baseUrl + res.path;

    if (res.update) {
      const upd = res.update(params);
      // Async resources (e.g. MAS users) return a Promise of the final record; sync ones return {endpoint, method}.
      if (upd && typeof (upd as Promise<unknown>).then === "function") {
        const data = await (upd as Promise<RaRecord>);
        return { data };
      }
      const sync = upd as { endpoint: string; method: string; body?: unknown };
      const options: { method: string; body?: string } = { method: sync.method };
      if (sync.method !== "GET" && "body" in sync) {
        options.body = JSON.stringify(sync.body, filterNullValues);
      }
      const { json } = await jsonClient(baseUrl + sync.endpoint, options);
      return { data: res.map(json) };
    }

    const { json } = await jsonClient(`${endpoint_url}/${encodeURIComponent(params.id)}`, {
      method: "PUT",
      body: JSON.stringify(params.data, filterNullValues),
    });
    return { data: res.map(json) };
  },

  updateMany: async (resource, params) => {
    log.debug("updateMany", resource, `${params.ids.length} ids`);
    const { res, homeserver } = resolveResource(resource);
    const endpoint_url = homeserver + res.path;
    const responses = await Promise.all(
      params.ids.map(id =>
        jsonClient(`${endpoint_url}/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(params.data, filterNullValues),
        })
      )
    );
    return { data: responses.map(({ json }) => json) };
  },

  create: async (resource, params) => {
    log.debug("create", resource);
    const { res, baseUrl } = resolveResource(resource);
    if (!("create" in res)) return Promise.reject(new Error(`Create not supported for ${resource}`));

    const create = await res.create(params.data);
    const endpoint_url = baseUrl + create.endpoint;
    const { json } = await jsonClient(endpoint_url, {
      method: create.method,
      body: JSON.stringify(create.body, filterNullValues),
    });

    // for some resources, the response is empty, so we return the adjusted input data as response
    if (create?.response) {
      return { data: create.response(params.data) };
    }

    // Use custom response handler if provided (e.g., for MAS)
    if (res.handleCreateResponse) {
      const converted = res.handleCreateResponse(json);
      return { data: converted };
    }

    return { data: res.map(json) };
  },

  createMany: async (resource: string, params: { ids: Identifier[]; data: RaRecord }) => {
    log.debug("createMany", resource, `${params.ids.length} ids`);
    const { res, homeserver } = resolveResource(resource);
    if (!("create" in res)) throw Error(`Create ${resource} is not allowed`);

    const responses = await Promise.all(
      params.ids.map(async id => {
        const cre = await res.create({ ...params.data, id });
        const endpoint_url = homeserver + cre.endpoint;
        return jsonClient(endpoint_url, {
          method: cre.method,
          body: JSON.stringify(cre.body, filterNullValues),
        });
      })
    );
    return { data: responses.map(({ json }) => json) };
  },

  delete: async (resource, params) => {
    log.debug("delete", resource, params.id);
    const { res, baseUrl } = resolveResource(resource);

    if ("delete" in res) {
      const del = res.delete(params);
      // Async resources (e.g. MAS users) return a Promise of the deleted record; sync ones return {endpoint, method}.
      if (del && typeof (del as Promise<unknown>).then === "function") {
        const data = await (del as Promise<RaRecord>);
        return { data };
      }
      const sync = del as { endpoint: string; method?: string; body?: unknown; response?: (prev: any) => any };
      const endpoint_url = baseUrl + sync.endpoint;
      const { json } = await jsonClient(endpoint_url, {
        method: "method" in sync && sync.method ? sync.method : "DELETE",
        body: "body" in sync ? JSON.stringify(sync.body) : null,
      });
      if (sync?.response) {
        return { data: sync.response(params.previousData) };
      }

      return { data: json };
    } else {
      const endpoint_url = baseUrl + res.path;
      const { json } = await jsonClient(`${endpoint_url}/${params.id}`, {
        method: "DELETE",
        body: JSON.stringify(params.previousData, filterNullValues),
      });
      return { data: json };
    }
  },

  deleteMany: async (resource, params) => {
    log.debug("deleteMany", resource, `${params.ids.length} ids`);
    const { res, baseUrl } = resolveResource(resource);

    if ("delete" in res) {
      const responses = await Promise.all(
        params.ids.map(async id => {
          const del = res.delete({ ...params, id: id });
          // Async-promise resources handle their own dispatch.
          if (del && typeof (del as Promise<unknown>).then === "function") {
            const data = await (del as Promise<RaRecord>);
            return { json: data };
          }
          const sync = del as { endpoint: string; method?: string; body?: unknown };
          const endpoint_url = baseUrl + sync.endpoint;
          return jsonClient(endpoint_url, {
            method: "method" in sync && sync.method ? sync.method : "DELETE",
            body: "body" in sync ? JSON.stringify(sync.body) : null,
          });
        })
      );

      return {
        data: responses.map(({ json }) => json),
      };
    } else {
      const endpoint_url = baseUrl + res.path;
      const responses = await Promise.all(
        params.ids.map(id =>
          jsonClient(`${endpoint_url}/${id}`, {
            method: "DELETE",
            // body: JSON.stringify(params.data, filterNullValues),  @FIXME
          })
        )
      );
      return { data: responses.map(({ json }) => json) };
    }
  },

  // Delete media by date or size (Synapse admin_api/media_admin_api.html#delete-local-media-by-date-or-size).
  deleteMedia,
  purgeRemoteMedia,
  uploadMedia,
  fetchEvent,
  getMediaInfo,
  quarantineMedia,
  unquarantineMedia,
  getFeatures,
  updateFeatures,
  getRateLimits,
  setRateLimits,
  getSentInviteCount,
  getCumulativeJoinedRoomCount,
  getAccountData,
  checkUsernameAvailability,
  blockRoom,
  deleteDevices,
  getRoomBlockStatus,
  joinUserToRoom,
  makeRoomAdmin,
  deleteUserMedia,
  deleteRoomMedia,
  quarantineRoomMedia,
  quarantineUserMedia,
  purgeHistory,
  getPurgeHistoryStatus,
  deleteRoom,
  getRoomDeleteStatus,
  redactUserEvents,
  getRedactStatus,
  suspendUser,
  shadowBanUser,
  resetPassword,
  loginAsUser,
  eraseUser,
  renewAccountValidity,
  allowCrossSigningReplacement,
  findUserByThreepid,
  findUserByAuthProvider,
  getEventByTimestamp,
  getEventContext,
  getRoomMessages,
  getRoomHierarchy,
  getAdminClientConfig,
  setAdminClientConfig,
  revokeRegistrationToken,
  masLockUser,
  masDeactivateUser,
  masSetAdmin,
  masSetPassword,
  masFinishSession,
  masRevokePersonalSession,
  masRegeneratePersonalSession,
  masFinishUserSession,
  getMASPolicyData,
  setMASPolicyData,

  ...etkeProviderMethods,
};

export default wrapWithLifecycle(baseDataProvider);
