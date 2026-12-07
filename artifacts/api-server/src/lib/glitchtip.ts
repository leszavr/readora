import type { GetAdminErrorsSummaryResponse } from "@workspace/api-zod";
import { z } from "zod/v4";

const CACHE_TTL_MS = 60_000;
const CACHE_TTL_ERROR_MS = 15_000;
const REQUEST_TIMEOUT_MS = 5_000;
const PAGE_SIZE = 100;
const MAX_PAGES_PER_PROJECT = 3;
const TOP_ISSUES = 5;
const DAY_MS = 86_400_000;

const slugPattern = /^[a-zA-Z0-9_-]+$/;
const decimalInteger = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
const nonBlank = z.string().refine((value) => value.trim().length > 0);
const issuePage = z.array(z.object({
  id: decimalInteger.refine((value) => value > 0),
  title: nonBlank.max(4096),
  culprit: z.string().max(4096).nullish(),
  level: nonBlank.max(32),
  count: decimalInteger,
  userCount: decimalInteger.nullable(),
  firstSeen: z.iso.datetime({ offset: true }),
  lastSeen: z.iso.datetime({ offset: true }),
  metadata: z.object({ type: z.string().max(256).nullish() }).nullish(),
  permalink: z.string().nullish(),
})).max(PAGE_SIZE);

type SummarySchema = ReturnType<typeof GetAdminErrorsSummaryResponse.parse>;
type AvailableSummary = Extract<SummarySchema, { available: true }>;
type Issue = Omit<AvailableSummary["top"][number], "firstSeen" | "lastSeen"> & {
  firstSeen: string;
  lastSeen: string;
};
type Summary = Exclude<SummarySchema, AvailableSummary> | (Omit<AvailableSummary, "top"> & { top: Issue[] });

let cache: { key: string; expiresAt: number; summary: Promise<Summary> } | undefined;

export function resetGlitchTipSummaryCache(): void {
  cache = undefined;
}

export async function getGlitchTipErrorsSummary(): Promise<Summary> {
  const url = process.env.GLITCHTIP_URL?.trim();
  const token = process.env.GLITCHTIP_TOKEN?.trim();
  const org = process.env.GLITCHTIP_ORG?.trim();
  const projects = [...new Set((process.env.GLITCHTIP_PROJECT ?? "").split(",").map((slug) => slug.trim()).filter(Boolean))];
  if (!url || !token || !org || projects.length === 0) {
    return { available: false, reason: "not_configured" };
  }

  const key = JSON.stringify([url, token, org, projects]);
  if (cache?.key === key && Date.now() < cache.expiresAt) return cache.summary;

  const entry = { key, expiresAt: Infinity, summary: loadSummary(url, token, org, projects) };
  cache = entry;
  const result = await entry.summary;
  entry.expiresAt = Date.now() + (result.available ? CACHE_TTL_MS : CACHE_TTL_ERROR_MS);
  return result;
}

async function loadSummary(url: string, token: string, org: string, projects: string[]): Promise<Summary> {
  try {
    const base = new URL(url);
    if (
      !["https:", "http:"].includes(base.protocol) || base.username || base.password || base.search || base.hash ||
      !slugPattern.test(org) || projects.some((slug) => !slugPattern.test(slug))
    ) throw new Error("Invalid GlitchTip configuration");
    base.pathname = base.pathname.replace(/\/*$/, "/");

    const now = Date.now();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
    try {
      const results = await Promise.all(projects.map((project) => fetchProject(base, token, org, project, signal)));
      const issues = results.flatMap(({ issues }) => [...issues.values()]);
      const unresolvedTruncated = results.some(({ truncated }) => truncated);
      const new24h = issues.filter(({ firstSeen }) => {
        const at = Date.parse(firstSeen);
        return at >= now - DAY_MS && at <= now;
      }).length;
      const top = issues.sort((a, b) => b.count - a.count || b.id - a.id).slice(0, TOP_ISSUES);
      return { available: true, unresolved: issues.length, unresolvedTruncated, new24h, top };
    } finally {
      controller.abort();
    }
  } catch {
    return { available: false, reason: "unreachable" };
  }
}

async function fetchProject(base: URL, token: string, org: string, project: string, signal: AbortSignal) {
  const endpoint = new URL(`api/0/projects/${org}/${project}/issues/`, base);
  endpoint.search = new URLSearchParams({ query: "is:unresolved", sort: "-count", limit: String(PAGE_SIZE) }).toString();
  const url = new URL(endpoint);
  const issues = new Map<number, Issue>();
  const visitedCursors = new Set<string>();

  for (let page = 0; page < MAX_PAGES_PER_PROJECT; page++) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal,
    });
    if (!response.ok) throw new Error("GlitchTip request failed");
    const rows = issuePage.parse(await response.json());
    for (const { metadata, permalink: _permalink, culprit, ...row } of rows) {
      if (Date.parse(row.firstSeen) > Date.parse(row.lastSeen)) throw new Error("Invalid issue timestamps");
      if (!issues.has(row.id)) {
        issues.set(row.id, {
          ...row,
          project,
          culprit: culprit || null,
          errorType: metadata?.type || null,
          // GlitchTip's UI route is stable and needs no upstream-supplied URL.
          permalink: new URL(`${org}/issues/${row.id}`, base).href,
        });
      }
    }

    const link = response.headers.get("link");
    if (!link) return { issues, truncated: rows.length === PAGE_SIZE };
    const cursor = nextCursor(link, endpoint);
    if (cursor === null) return { issues, truncated: false };
    if (visitedCursors.has(cursor)) return { issues, truncated: true };
    visitedCursors.add(cursor);
    url.searchParams.set("cursor", cursor);
  }
  return { issues, truncated: true };
}

function nextCursor(link: string, endpoint: URL): string | null {
  // GlitchTip 6.2.6 can wrap the Link value in a Python set representation.
  if (link.startsWith("{'") && link.endsWith("'}")) link = link.slice(2, -2);
  const next = [...link.matchAll(/<([^>]*)>([^<]*)/g)]
    .filter(([, , params]) => /;\s*rel\s*=\s*(?:"next"|next)\s*(?:[;,]|$)/i.test(params));
  if (next.length !== 1) throw new Error("Invalid GlitchTip pagination");
  const [, href, params] = next[0];
  const results = /;\s*results\s*=\s*(?:"(true|false)"|(true|false))\s*(?:[;,]|$)/i.exec(params);
  if ((results?.[1] ?? results?.[2])?.toLowerCase() === "false") return null;

  const url = new URL(href, endpoint);
  if (url.origin !== endpoint.origin || url.pathname !== endpoint.pathname || url.username || url.password || url.hash) {
    throw new Error("Invalid GlitchTip pagination destination");
  }
  for (const [name, value] of url.searchParams) {
    if (name !== "cursor" && endpoint.searchParams.get(name) !== value) throw new Error("Invalid GlitchTip pagination filter");
  }
  const cursors = url.searchParams.getAll("cursor");
  if (cursors.length !== 1 || !cursors[0].trim()) throw new Error("Invalid GlitchTip cursor");
  return cursors[0];
}
