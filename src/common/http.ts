import type { Request, Response } from '@paperback/types'

export const HTML_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
export const JSON_ACCEPT = 'application/json, text/javascript, */*;q=0.01'
export const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
export const ACCEPT_LANGUAGE = 'en-US,en;q=0.9'

export type HttpRequestOptions = {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: ArrayBuffer | object | string
  cookies?: Record<string, string>
  /** Status codes that should not throw. Defaults to 2xx. */
  allowedStatuses?: number[]
}

export type HttpResponse = {
  readonly response: Response
  readonly data: ArrayBuffer
  text(): string
  json<T>(): T
}

/** Sends a request through Paperback's request manager (including interceptors). */
export async function sendRequest(
  options: HttpRequestOptions
): Promise<HttpResponse> {
  const request: Request = {
    url: options.url,
    method: options.method ?? 'GET',
    headers: options.headers,
    body: options.body,
    cookies: options.cookies,
  }

  const [response, data] = await Application.scheduleRequest(request)
  const allowed = options.allowedStatuses
  const isOk = allowed
    ? allowed.includes(response.status)
    : response.status >= 200 && response.status < 300

  if (!isOk) {
    throw new Error(`HTTP ${response.status} for ${request.url}`)
  }

  return {
    response,
    data,
    text: () => Application.arrayBufferToUTF8String(data),
    json: <T>() => JSON.parse(Application.arrayBufferToUTF8String(data)) as T,
  }
}

/** Joins a base URL with a path (which may already include a query string). */
export function joinUrl(baseUrl: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('//')) return `https:${path}`
  if (!path) return baseUrl
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

/** Encodes query parameters onto a URL. */
export function withQuery(
  url: string,
  params: Record<string, string | number | undefined>
): string {
  const pairs: string[] = []
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    }
  }
  if (pairs.length === 0) return url
  return `${url}${url.includes('?') ? '&' : '?'}${pairs.join('&')}`
}

export function decodeEntities(value: string): string {
  return Application.decodeHTMLEntities(value)
}
