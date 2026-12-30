import {
  ContentRating,
  type Chapter,
  type MangaInfo,
  type MangaInfoExtra,
  type SearchResultItem,
  type SourceManga,
  type TagSection,
} from '@paperback/types'

import { selectElement, selectElements } from '../common/html.js'
import {
  BASE_URL,
  CHAPTER_SELECTOR,
  COVER_SELECTOR,
  FILE_EXTENSION,
  MATURE_GENRES,
  SUGGESTIVE_GENRES,
} from './constants.js'
import { absoluteUrl, nonEmpty, titleFromPath, toPath } from './utils.js'

/** Parses linked series, without covers; the site lists the same series once per file. */
export function parseItems(html: string, selector: string): SearchResultItem[] {
  const seen = new Set<string>()
  const items: SearchResultItem[] = []

  for (const el of selectElements(html, selector)) {
    const id = toPath(el.getAttribute('href') ?? '')
    const title = titleFromPath(id)
    if (!id || !title || seen.has(id)) continue
    seen.add(id)
    items.push({
      mangaId: id,
      title,
      imageUrl: '',
      subtitle: undefined,
      contentRating: ContentRating.EVERYONE,
    })
  }

  return items
}

export function parseCover(html: string): string | undefined {
  const cover = selectElement(html, COVER_SELECTOR)?.getAttribute('src')
  return cover ? absoluteUrl(cover) : undefined
}

export function parseContent(html: string, contentId: string): MangaInfo {
  const authors = selectElements(html, "p.staff a[itemprop='author']")
    .map((el) => el.textContent.trim())
    .filter(Boolean)
  const genres = selectElements(html, "div.genres a[itemprop='genre']")
    .map((el) => el.textContent.trim())
    .filter(Boolean)
  const cover = selectElement(html, "img[itemprop='image']")?.getAttribute('src')
  const rating = ratingForGenres(genres)

  const tagGroups: TagSection[] | undefined = nonEmpty(genres)
    ? [
        {
          id: 'genres',
          title: 'Genres',
          tags: genres.map((genre) => ({
            id: genre.toLowerCase(),
            title: genre,
            contentRating: ratingForGenres([genre]),
          })),
        },
      ]
    : undefined

  const extras: MangaInfoExtra[] = nonEmpty(authors)
    ? [
        {
          type: 'staff',
          id: 'staff',
          title: 'Authors',
          items: authors.map((name) => ({
            id: name.toLowerCase(),
            staff: {
              imageUrl: '',
              title: name,
              subtitle: 'Author',
            },
          })),
        },
      ]
    : []

  return {
    primaryTitle:
      selectElement(html, "span.title[itemprop='name']")?.textContent.trim() ||
      titleFromPath(contentId),
    secondaryTitles: [],
    thumbnailUrl: cover ? absoluteUrl(cover) : '',
    synopsis: '',
    contentRating: rating,
    status:
      selectElement(html, 'span.scanstatus')?.textContent.trim() === 'Yes'
        ? 'Completed'
        : 'Ongoing',
    shareUrl: `${BASE_URL}${contentId}`,
    tagGroups,
    extras: extras.length ? extras : undefined,
  }
}

export function ratingForGenres(genres: string[]): ContentRating {
  const lower = genres.map((genre) => genre.toLowerCase())
  if (lower.some((genre) => MATURE_GENRES.includes(genre)))
    return ContentRating.ADULT
  if (lower.some((genre) => SUGGESTIVE_GENRES.includes(genre)))
    return ContentRating.MATURE
  return ContentRating.EVERYONE
}

/** Each file in the series folder is one chapter, newest first. */
export function parseChapters(html: string, sourceManga: SourceManga): Chapter[] {
  const seriesTitle =
    selectElement(html, "span.title[itemprop='name']")?.textContent.trim() ?? ''

  const chapters = selectElements(html, CHAPTER_SELECTOR)
    .flatMap((el): Chapter[] => {
      const row = el.parent?.parent
      const id = toPath(el.getAttribute('href') ?? '')
      if (!id.startsWith('/reader/')) return []

      const fileName =
        row?.querySelector('td:first-child a')?.textContent.trim() ?? ''
      const title = fileName.replace(FILE_EXTENSION, '').trim() || undefined
      const { number, volume } = parseChapterNumbers(fileName, seriesTitle)
      const dateText = row?.querySelector('td:nth-child(3)')?.textContent.trim() ?? ''
      const date = parseDate(dateText) ?? new Date(0)

      return [
        {
          chapterId: id,
          sourceManga,
          langCode: 'ENG',
          chapNum: number,
          volume,
          title,
          publishDate: date,
          sortingIndex: 0,
        },
      ]
    })
    .reverse()

  chapters.forEach((chapter, index) => {
    chapter.sortingIndex = index
  })
  return chapters
}

/**
 * Reads `v01`/`vol 1` and `c001`/`ch. 1` markers from a file name. A chapter
 * range like `c001-008` counts as its last chapter; volume-only files are
 * numbered by volume.
 */
export function parseChapterNumbers(
  fileName: string,
  seriesTitle: string
): { number: number; volume?: number } {
  let name = fileName.replace(FILE_EXTENSION, '')
  if (seriesTitle) {
    name = name.split(seriesTitle).join(' ')
  }
  name = name.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')

  const volumeMatch = name.match(/(?:^|[\s_])v(?:ol(?:ume)?)?\.?\s*(\d+(?:\.\d+)?)/i)
  const volume = volumeMatch ? Number(volumeMatch[1]) : undefined

  const chapterMatch = name.match(
    /(?:^|[\s_])c(?:h(?:apter)?)?\.?\s*(\d+(?:\.\d+)?)(?:\s*-\s*c?(\d+(?:\.\d+)?))?/i
  )
  if (chapterMatch) {
    return { number: Number(chapterMatch[2] ?? chapterMatch[1]), volume }
  }

  if (volume !== undefined) {
    return { number: volume, volume }
  }

  const bare = name.match(/(?:^|\s)(\d+(?:\.\d+)?)(?:\s|$)/)
  return { number: bare ? Number(bare[1]) : -1, volume }
}

/** Dates are `YYYY-MM-DD HH:mm` in local time, or relative (`5 minutes ago`) for recent files. */
export function parseDate(text: string): Date | undefined {
  if (text.endsWith('ago')) {
    const [amountText, unit = ''] = text.split(/\s+/)
    const amount = Number.parseInt(amountText ?? '', 10)
    if (Number.isNaN(amount)) return undefined

    const date = new Date()
    if (unit.startsWith('sec')) date.setSeconds(date.getSeconds() - amount)
    else if (unit.startsWith('min')) date.setMinutes(date.getMinutes() - amount)
    else if (unit.startsWith('hour')) date.setHours(date.getHours() - amount)
    else if (unit.startsWith('day')) date.setDate(date.getDate() - amount)
    return date
  }

  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/)
  if (!match) return undefined
  const [, year, month, day, hour = '0', minute = '0'] = match
  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute)
  )
}

export function parsePages(html: string): string[] {
  const reader = selectElement(html, 'div#reader')
  const path = reader?.getAttribute('data-path')
  const filesJson = reader?.getAttribute('data-files')
  if (!path || !filesJson) {
    throw new Error('Invalid chapter data. Refresh the chapter list and try again.')
  }

  const files: unknown = JSON.parse(filesJson)
  if (!Array.isArray(files)) {
    throw new Error('Invalid chapter data. Refresh the chapter list and try again.')
  }
  return files
    .map((file) => (typeof file === 'string' ? file : ''))
    .filter(Boolean)
    .map(
      (file) =>
        `${BASE_URL}/reader/image?path=${encodeURIComponent(path)}&file=${encodeURIComponent(file)}`
    )
}
