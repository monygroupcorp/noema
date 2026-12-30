// =============================================================================
// remiliaDb — read a RemiliaDB (remilia.net) list into dataset-ready image URLs.
// =============================================================================
//
// RemiliaDB has no single "my tagged images" endpoint (docs.remilia.net/api/endpoints
// #remilia-db-lists); the closest real primitive is a LIST — an ordered collection of posts
// the signed-in user curates. The caller names a list by title (e.g. one they built from their
// tagged RemiliaDB uploads); this module finds it, reads every page of posts, and resolves each
// post to an image URL.
//
// The post object's own schema is NOT documented beyond `{id}` on this endpoint (the reference
// page shows only "selected fields" in its examples); `extractPostImageUrl` tries the field
// names real booru-style APIs commonly use and REPORTS what it could not resolve (`skippedPostIds`)
// rather than guessing silently wrong — see that function's own comment.
// =============================================================================

import { REMILIA_API_BASE } from './remiliaOAuth.js'

/** A refused RemiliaDB read — a bad list title, or a non-OK API response. */
export class RemiliaImportError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'RemiliaImportError'
    if (status !== undefined) this.status = status
  }
}

/** The stored access token is missing, unreadable, past refresh, or RemiliaDB rejected it (401/403). */
export class RemiliaAuthRequiredError extends RemiliaImportError {
  constructor(message = 'connect your RemiliaDB account to import from it') {
    super(message, 401)
    this.name = 'RemiliaAuthRequiredError'
  }
}

/** The bearer-authenticated JSON GET seam. Injected (real impl below; fake in tests). */
export interface RemiliaFetcher {
  fetchJson(url: string, accessToken: string): Promise<unknown>
}

/** The real fetcher — global fetch (Node 18+). A 401/403 means the access token is dead;
 *  everything else non-OK is a generic `RemiliaImportError`. */
export const httpRemiliaFetcher: RemiliaFetcher = {
  async fetchJson(url: string, accessToken: string): Promise<unknown> {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
    if (res.status === 401 || res.status === 403) throw new RemiliaAuthRequiredError()
    if (!res.ok) throw new RemiliaImportError(`RemiliaDB request failed: ${url} → ${res.status}`, res.status)
    return res.json()
  },
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

/** List/post responses document EITHER a `{ data: {...} }` envelope or (per the Lists section's
 *  own examples) an unwrapped body — tolerate both rather than assume one. */
function envelope(raw: unknown): Record<string, unknown> | undefined {
  const r = asRecord(raw)
  return asRecord(r?.data) ?? r
}

/** Field names real booru-style APIs use for a post's full image, tried in this order.
 *  UNCONFIRMED against a live RemiliaDB response — see file header. */
const IMAGE_URL_FIELDS = ['file_url', 'image_url', 'sample_url', 'url']

/** The first plausible image-URL field on a post record, or `undefined` if none matched
 *  (see `IMAGE_URL_FIELDS`'s caveat). */
export function extractPostImageUrl(post: Record<string, unknown>): string | undefined {
  for (const field of IMAGE_URL_FIELDS) {
    const v = post[field]
    if (typeof v === 'string' && v.length > 0) return v
  }
  return undefined
}

/** Find a list the signed-in user can see, by exact (case-insensitive) title. Falls back to the
 *  search's first result when no title matches exactly. `undefined` when nothing matches at all. */
export async function findRemiliaListId(fetcher: RemiliaFetcher, accessToken: string, title: string): Promise<number | undefined> {
  const url = `${REMILIA_API_BASE}/remilia-db/lists?${new URLSearchParams({ q: title, page: '1' })}`
  const data = envelope(await fetcher.fetchJson(url, accessToken))
  const listIds = Array.isArray(data?.list_ids) ? (data!.list_ids as unknown[]) : []
  const lists = asRecord(asRecord(data?.global)?.booru_lists) ?? {}
  const wanted = title.trim().toLowerCase()
  for (const id of listIds) {
    const entry = asRecord(lists[String(id)])
    if (typeof entry?.title === 'string' && entry.title.trim().toLowerCase() === wanted) return Number(id)
  }
  return listIds.length ? Number(listIds[0]) : undefined
}

export interface RemiliaListImport {
  listId: number
  /** Image URLs resolved from the list's posts, in the list's own saved order. */
  mediaUrls: string[]
  /** Posts whose image URL this module could not resolve (see `extractPostImageUrl`). */
  skippedPostIds: number[]
}

/** Read every page of `listId` and resolve each post to an image URL. Stops once every post id
 *  has been seen once — the docs say a page past the end repeats the last page. */
export async function readRemiliaList(fetcher: RemiliaFetcher, accessToken: string, listId: number): Promise<RemiliaListImport> {
  const mediaUrls: string[] = []
  const skippedPostIds: number[] = []
  const seenPostIds = new Set<number>()
  let page = 1
  for (;;) {
    const url = `${REMILIA_API_BASE}/remilia-db/lists/${listId}?${new URLSearchParams({ sort: 'list', page: String(page) })}`
    const data = envelope(await fetcher.fetchJson(url, accessToken))
    const postIds = Array.isArray(data?.post_ids) ? (data!.post_ids as unknown[]).map(Number) : []
    const posts = asRecord(asRecord(data?.global)?.booru_posts) ?? {}
    const fresh = postIds.filter((id) => !seenPostIds.has(id))
    if (fresh.length === 0) break
    for (const id of fresh) {
      seenPostIds.add(id)
      const post = asRecord(posts[String(id)])
      const imageUrl = post && extractPostImageUrl(post)
      if (imageUrl) mediaUrls.push(imageUrl)
      else skippedPostIds.push(id)
    }
    const total = Number(data?.total)
    if (!Number.isFinite(total) || seenPostIds.size >= total) break
    page += 1
  }
  return { listId, mediaUrls, skippedPostIds }
}

/** Find `listTitle` and resolve it to dataset-ready image URLs. Throws `RemiliaImportError`
 *  when no list by that title is visible to this account. */
export async function resolveRemiliaListImport(fetcher: RemiliaFetcher, accessToken: string, listTitle: string): Promise<RemiliaListImport> {
  const listId = await findRemiliaListId(fetcher, accessToken, listTitle)
  if (listId === undefined) throw new RemiliaImportError(`no RemiliaDB list named '${listTitle}' is visible to this account`)
  return readRemiliaList(fetcher, accessToken, listId)
}
