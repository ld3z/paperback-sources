import {
  ContentRating,
  DiscoverSectionType,
  type Chapter,
  type ChapterDetails,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type Metadata,
  type PagedResults,
  type SearchQuery,
  type SearchResultItem,
  type SourceManga,
} from '@paperback/types'

import { JSON_ACCEPT, joinUrl, sendRequest } from '../common/http.js'
import { loadHistory, recordSeries } from './history.js'
import { CubariInterceptor } from './interceptor.js'
import {
  BASE_URL,
  SEARCH_FALLBACK_MSG,
  type HistoryEntry,
  type SeriesDto,
} from './model.js'
import {
  chaptersFromSeries,
  contentIdFromPath,
  isInlineChapterId,
  mangaInfoFromSeries,
  pageSrc,
  searchItemFromSeries,
  seriesApiPath,
} from './parsers.js'
import type CubariConfig from './pbconfig.js'
import { CubariSettingsForm } from './settings.js'

const PINNED_SECTION = 'pinned'
const HISTORY_SECTION = 'history'

function bytesToBase64Url(bytes: Uint8Array): string {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let output = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    output += alphabet[(triple >> 18) & 63]
    output += alphabet[(triple >> 12) & 63]
    output += b === undefined ? '' : alphabet[(triple >> 6) & 63]
    output += c === undefined ? '' : alphabet[triple & 63]
  }
  return output.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function utf8Bytes(input: string): Uint8Array {
  const bytes: number[] = []
  for (const char of input) {
    const cp = char.codePointAt(0)!
    if (cp < 0x80) bytes.push(cp)
    else if (cp < 0x800)
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    else if (cp < 0x10000)
      bytes.push(
        0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
    else
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
  }
  return Uint8Array.from(bytes)
}

function splitHttpUrl(value: string): { host: string; pathname: string } | null {
  const match = value.match(/^https?:\/\/([^/?#]+)([^?#]*)/i)
  if (!match) return null
  return {
    host: match[1]!,
    pathname: match[2] || '/',
  }
}

/** Converts known hosting URLs into Cubari's `{source}/{slug}` content ids. */
export function parseExternalUrl(
  input: string
): { source: string; slug: string } | null {
  const parsed = splitHttpUrl(input.trim())
  if (!parsed) return null

  const host = parsed.host.toLowerCase()
  const segments = parsed.pathname.split('/').filter(Boolean)

  if (
    host.endsWith('imgur.com') &&
    segments.length >= 2 &&
    ['a', 'gallery'].includes(segments[0]!)
  ) {
    return { source: 'imgur', slug: segments[1]! }
  }
  if (host.endsWith('reddit.com') && segments.length >= 2 && segments[0] === 'gallery') {
    return { source: 'reddit', slug: segments[1]! }
  }
  if (host === 'imgchest.com' && segments.length >= 2 && segments[0] === 'p') {
    return { source: 'imgchest', slug: segments[1]! }
  }
  if (host.endsWith('catbox.moe') && segments.length >= 2 && segments[0] === 'c') {
    return { source: 'catbox', slug: segments[1]! }
  }
  if (host.endsWith('cubari.moe') && segments.length >= 3) {
    return { source: segments[1]!, slug: segments[2]! }
  }
  if (host.endsWith('.githubusercontent.com')) {
    const src = host.split('.')[0]!
    return {
      source: 'gist',
      slug: bytesToBase64Url(utf8Bytes(`${src}${parsed.pathname}`)),
    }
  }

  return null
}

function historyToSearchItem(entry: HistoryEntry): SearchResultItem {
  return {
    mangaId: entry.id,
    title: entry.title,
    imageUrl: entry.cover,
    subtitle: entry.subtitle,
    contentRating: ContentRating.EVERYONE,
  }
}

function historyToDiscoverItem(entry: HistoryEntry): DiscoverSectionItem {
  return {
    type: 'simpleCarouselItem',
    mangaId: entry.id,
    title: entry.title,
    imageUrl: entry.cover,
    subtitle: entry.subtitle,
    contentRating: ContentRating.EVERYONE,
  }
}

export class CubariExtension implements ExtensionImpl<typeof CubariConfig> {
  private readonly interceptor = new CubariInterceptor('cubari')

  async initialise(): Promise<void> {
    this.interceptor.registerInterceptor()
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const id = this.normalizeId(mangaId)
    const series = await this.fetchSeries(id)
    const mangaInfo = mangaInfoFromSeries(series, id)
    recordSeries({
      id,
      title: mangaInfo.primaryTitle,
      cover: mangaInfo.thumbnailUrl,
      subtitle: [series.author, series.artist].filter(Boolean).join(' · ') || undefined,
    })
    return { mangaId: id, mangaInfo }
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const series = await this.fetchSeries(sourceManga.mangaId)
    return chaptersFromSeries(series, sourceManga)
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const pages = await this.fetchPages(
      chapter.sourceManga.mangaId,
      chapter.chapterId
    )
    return {
      id: chapter.chapterId,
      mangaId: chapter.sourceManga.mangaId,
      pages,
    }
  }

  async getSearchResults(
    query: SearchQuery<Metadata>
  ): Promise<PagedResults<SearchResultItem>> {
    const text = query.title.trim()

    if (text.toLowerCase().startsWith('cubari:')) {
      const path = text.slice('cubari:'.length).replace(/^\/+/, '')
      const [source, ...slugParts] = path.split('/')
      if (!source || slugParts.length === 0) {
        throw new Error(SEARCH_FALLBACK_MSG)
      }
      return {
        items: [await this.fetchSeriesHighlight(`${source}/${slugParts.join('/')}`)],
        metadata: undefined,
      }
    }

    const external = parseExternalUrl(text)
    if (external) {
      return {
        items: [await this.fetchSeriesHighlight(`${external.source}/${external.slug}`)],
        metadata: undefined,
      }
    }

    const history = loadHistory()
    const results = text
      ? history.filter((entry) =>
          `${entry.title} ${entry.subtitle ?? ''} ${entry.id}`
            .toLowerCase()
            .includes(text.toLowerCase())
        )
      : history

    return { items: results.map(historyToSearchItem), metadata: undefined }
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return [
      {
        id: PINNED_SECTION,
        title: 'Pinned',
        type: DiscoverSectionType.simpleCarousel,
      },
      {
        id: HISTORY_SECTION,
        title: 'History',
        type: DiscoverSectionType.simpleCarousel,
      },
    ]
  }

  async getDiscoverSectionItems(
    section: DiscoverSection
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const history = loadHistory()
    const entries =
      section.id === PINNED_SECTION
        ? history.filter((entry) => entry.pinned)
        : section.id === HISTORY_SECTION
          ? history.filter((entry) => !entry.pinned)
          : []
    return { items: entries.map(historyToDiscoverItem), metadata: undefined }
  }

  async getSettingsForm(): Promise<Form> {
    return new CubariSettingsForm()
  }

  private normalizeId(mangaId: string): string {
    const trimmed = mangaId.trim()
    if (/^https?:\/\//i.test(trimmed)) {
      const external = parseExternalUrl(trimmed)
      if (external) return `${external.source}/${external.slug}`
      if (trimmed.includes('/read/')) return contentIdFromPath(trimmed)
      return trimmed.replace(/^\/+|\/+$/g, '')
    }
    if (trimmed.startsWith('/read/')) return contentIdFromPath(trimmed)
    return trimmed.replace(/^\/+|\/+$/g, '')
  }

  private async fetchSeries(contentId: string): Promise<SeriesDto> {
    const response = await sendRequest({
      url: joinUrl(BASE_URL, seriesApiPath(contentId)),
      headers: { Accept: JSON_ACCEPT, Referer: `${BASE_URL}/` },
    })
    return response.json<SeriesDto>()
  }

  private async fetchSeriesHighlight(
    contentId: string
  ): Promise<SearchResultItem> {
    const series = await this.fetchSeries(contentId)
    const item = searchItemFromSeries(series, contentId)
    recordSeries({
      id: contentId,
      title: item.title,
      cover: item.imageUrl,
      subtitle: item.subtitle,
    })
    return item
  }

  private async fetchPages(
    contentId: string,
    chapterId: string
  ): Promise<string[]> {
    if (!isInlineChapterId(chapterId)) {
      const path = chapterId.startsWith('/') ? chapterId : `/${chapterId}`
      const response = await sendRequest({
        url: joinUrl(BASE_URL, path),
        headers: { Accept: JSON_ACCEPT, Referer: `${BASE_URL}/` },
      })
      const payload: unknown = response.json()
      if (!Array.isArray(payload)) {
        throw new Error('Cubari chapter pages were not an array')
      }
      return payload.map(pageSrc)
    }

    const parts = chapterId.split('/').filter(Boolean)
    const groupKey = parts[parts.length - 1]
    const chapterKey = parts[parts.length - 2]
    if (!groupKey || !chapterKey) {
      throw new Error('Invalid Cubari chapter id')
    }

    const series = await this.fetchSeries(contentId)
    const group = series.chapters?.[chapterKey]?.groups?.[groupKey]
    if (!Array.isArray(group)) {
      throw new Error('Cubari chapter pages were unavailable')
    }
    return group.map(pageSrc)
  }
}

export const Cubari = new CubariExtension()
