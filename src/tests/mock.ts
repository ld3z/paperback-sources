import type {
  ChapterDetails,
  DiscoverSectionItem,
  Request,
  Response,
} from '@paperback/types'

export type MockResponse = {
  status: number
  body: string | object
}

export function textToArrayBuffer(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text)
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  )
}

/** Replaces `Application.scheduleRequest` with a deterministic stub. */
export function mockRequests(handler: (request: Request) => MockResponse): {
  calls: Request[]
  restore: () => void
} {
  const original = Application.scheduleRequest
  const calls: Request[] = []

  Application.scheduleRequest = async (
    request: Request
  ): Promise<[Response, ArrayBuffer]> => {
    calls.push(request)
    const result = handler(request)
    const body =
      typeof result.body === 'string'
        ? result.body
        : JSON.stringify(result.body)
    return [
      {
        url: request.url,
        headers: {},
        status: result.status,
        cookies: [],
      },
      textToArrayBuffer(body),
    ]
  }

  return {
    calls,
    restore: () => {
      Application.scheduleRequest = original
    },
  }
}

export function pagesOf(details: ChapterDetails): string[] {
  if (!('pages' in details)) throw new Error('Expected an image chapter')
  return details.pages
}

export function mangaIdsOf(items: DiscoverSectionItem[]): string[] {
  return items
    .filter((item): item is Extract<DiscoverSectionItem, { mangaId: string }> =>
      'mangaId' in item
    )
    .map((item) => item.mangaId)
}

export function imageUrlsOf(items: DiscoverSectionItem[]): string[] {
  return items
    .filter((item): item is Extract<DiscoverSectionItem, { imageUrl: string }> =>
      'imageUrl' in item
    )
    .map((item) => item.imageUrl)
}
