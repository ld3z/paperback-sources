import {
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

import { HTML_ACCEPT, joinUrl, sendRequest, withQuery } from '../common/http.js'
import {
  BASE_URL,
  FEED_RECENT,
  LOGGED_OUT_MESSAGE,
  PAGE_SIZE,
  RECENT_SELECTOR,
  SEARCH_SELECTOR,
} from './constants.js'
import { MadokamiAuthInterceptor } from './interceptor.js'
import { parseChapters, parseContent, parseCover, parseItems, parsePages } from './parsers.js'
import type MadokamiConfig from './pbconfig.js'
import { MadokamiSettingsForm } from './settings.js'
import { detailsPath } from './utils.js'

export class MadokamiExtension implements ExtensionImpl<typeof MadokamiConfig> {
  private readonly interceptor = new MadokamiAuthInterceptor('madokami')

  async initialise(): Promise<void> {
    this.interceptor.registerInterceptor()
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    return {
      mangaId,
      mangaInfo: parseContent(await this.fetchHtml(detailsPath(mangaId)), mangaId),
    }
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    return parseChapters(await this.fetchHtml(sourceManga.mangaId), sourceManga)
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    if (!chapter.chapterId.startsWith('/')) {
      throw new Error('Refresh the chapter list and open the chapter again.')
    }
    return {
      id: chapter.chapterId,
      mangaId: chapter.sourceManga.mangaId,
      pages: parsePages(await this.fetchHtml(chapter.chapterId)),
    }
  }

  async getSearchResults(
    query: SearchQuery<Metadata>,
    metadata: Metadata | undefined
  ): Promise<PagedResults<SearchResultItem>> {
    const text = query.title.trim()
    const page = this.pageFromMetadata(metadata)
    const items = text
      ? parseItems(
          await this.fetchHtml('/search', { q: text }),
          SEARCH_SELECTOR
        )
      : parseItems(await this.fetchHtml('/recent'), RECENT_SELECTOR)
    return this.pageWithCovers(items, page)
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return [
      {
        id: FEED_RECENT,
        title: 'Recent Manga',
        type: DiscoverSectionType.simpleCarousel,
      },
    ]
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: Metadata | undefined
  ): Promise<PagedResults<DiscoverSectionItem>> {
    if (section.id !== FEED_RECENT) return { items: [], metadata: undefined }
    const page = this.pageFromMetadata(metadata)
    const { items, metadata: nextPage } = await this.pageWithCovers(
      parseItems(await this.fetchHtml('/recent'), RECENT_SELECTOR),
      page
    )
    return {
      items: items.map((item) => ({
        type: 'simpleCarouselItem' as const,
        mangaId: item.mangaId,
        title: item.title,
        imageUrl: item.imageUrl,
        subtitle: item.subtitle,
        contentRating: item.contentRating,
      })),
      metadata: nextPage,
    }
  }

  async getSettingsForm(): Promise<Form> {
    return new MadokamiSettingsForm()
  }

  private pageFromMetadata(metadata?: Metadata): number {
    const raw =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata['page']
        : undefined
    const page = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
  }

  private async fetchHtml(
    path: string,
    params?: Record<string, string | number | undefined>,
    retries = 0
  ): Promise<string> {
    const url = withQuery(joinUrl(BASE_URL, path), params ?? {})
    try {
      const response = await sendRequest({
        url,
        headers: { Accept: HTML_ACCEPT, Referer: `${BASE_URL}/` },
        allowedStatuses: [200, 401],
      })
      if (response.response.status === 401) {
        throw new Error(LOGGED_OUT_MESSAGE)
      }
      return response.text()
    } catch (error) {
      if (retries > 0) return this.fetchHtml(path, params, retries - 1)
      throw error
    }
  }

  /** The site returns whole lists without pagination, so they are paged locally. */
  private async pageWithCovers(
    items: SearchResultItem[],
    page: number
  ): Promise<PagedResults<SearchResultItem>> {
    const start = (page - 1) * PAGE_SIZE
    const pageItems = items.slice(start, start + PAGE_SIZE)

    const withCovers = await Promise.all(
      pageItems.map(async (item) => ({
        ...item,
        imageUrl: (await this.fetchCover(item.mangaId)) || item.imageUrl,
      }))
    )

    return {
      items: withCovers,
      metadata:
        start + PAGE_SIZE < items.length ? { page: page + 1 } : undefined,
    }
  }

  /** Covers only appear on series detail pages. */
  private async fetchCover(contentId: string): Promise<string | undefined> {
    try {
      const html = await this.fetchHtml(detailsPath(contentId), undefined, 2)
      return parseCover(html)
    } catch {
      return undefined
    }
  }
}

export const Madokami = new MadokamiExtension()
