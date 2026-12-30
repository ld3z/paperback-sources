import {
  ContentRating,
  type Chapter,
  type SearchResultItem,
  type SourceManga,
  type TagSection,
  type MangaInfoExtra,
} from '@paperback/types'

import { BASE_URL, STATUS_REGEX, VOLUME_UNSPECIFIED, type SeriesDto } from './model.js'

export function contentIdFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  // /read/{source}/{slug}/...
  if (parts[0] === 'read' && parts.length >= 3) {
    return `${parts[1]}/${parts[2]}`
  }
  return parts.slice(0, 2).join('/')
}

export function seriesPath(contentId: string): string {
  return `/read/${contentId}`
}

export function seriesApiPath(contentId: string): string {
  const [source, ...slugParts] = contentId.split('/')
  if (!source || slugParts.length === 0) {
    throw new Error('Invalid Cubari content id')
  }
  return `/read/api/${source}/series/${slugParts.join('/')}/`
}

export function absoluteUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('//')) return `https:${url}`
  if (/^https?:\/\//i.test(url)) return url
  return url.startsWith('/') ? `${BASE_URL}${url}` : `${BASE_URL}/${url}`
}

export function pageSrc(value: unknown): string {
  if (typeof value === 'string') return absoluteUrl(value)
  if (value && typeof value === 'object' && 'src' in value) {
    const src = (value as { src?: unknown }).src
    if (typeof src === 'string') return absoluteUrl(src)
  }
  throw new Error('Invalid Cubari page entry')
}

export function volumeText(volume: unknown): string | undefined {
  const text = volume == null ? '' : String(volume)
  return VOLUME_UNSPECIFIED.has(text) ? undefined : text || undefined
}

export function parseStatus(description?: string | null): string | undefined {
  const match = description?.match(STATUS_REGEX)
  switch (match?.[1]?.trim().toLowerCase()) {
    case 'ongoing':
      return 'Ongoing'
    case 'completed':
      return 'Completed'
    case 'cancelled':
      return 'Cancelled'
    default:
      return undefined
  }
}

export function cleanDescription(description?: string | null): string | undefined {
  if (!description) return undefined
  return (
    description
      .replace(STATUS_REGEX, '')
      .replace(/\n?Tags:\s*[\s\S]*$/i, '')
      .trim() || undefined
  )
}

export function parseTags(description?: string | null): TagSection | undefined {
  if (!description || !/Tags:\s*/i.test(description)) return undefined
  const raw = description.split(/Tags:\s*/i)[1]?.trim()
  if (!raw) return undefined
  const tags = raw
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => ({ id: tag.toLowerCase(), title: tag }))
  return tags.length ? { id: 'tags', title: 'Tags', tags } : undefined
}

export function mangaInfoFromSeries(
  series: SeriesDto,
  contentId: string
): SourceManga['mangaInfo'] {
  const cover = absoluteUrl(series.coverUrl || series.cover || '')
  const authors = [series.author, series.artist].filter(
    (name): name is string => Boolean(name)
  )
  const uniqueAuthors = [...new Set(authors)]
  const tagGroups = parseTags(series.description)
  const extras: MangaInfoExtra[] = uniqueAuthors.length
    ? [
        {
          type: 'staff',
          id: 'staff',
          title: 'Staff',
          items: uniqueAuthors.map((name) => ({
            id: name.toLowerCase(),
            staff: {
              imageUrl: '',
              title: name,
              subtitle: [series.author === name ? 'Author' : undefined, series.artist === name ? 'Artist' : undefined]
                .filter(Boolean)
                .join(' / '),
            },
          })),
        },
      ]
    : []

  return {
    primaryTitle: series.title,
    secondaryTitles: [],
    thumbnailUrl: cover,
    synopsis: cleanDescription(series.description) ?? '',
    status: parseStatus(series.description),
    contentRating: ContentRating.EVERYONE,
    shareUrl: absoluteUrl(seriesPath(contentId)),
    tagGroups: tagGroups ? [tagGroups] : undefined,
    extras: extras.length ? extras : undefined,
  }
}

export function searchItemFromSeries(
  series: SeriesDto,
  contentId: string
): SearchResultItem {
  return {
    mangaId: contentId,
    title: series.title,
    imageUrl: absoluteUrl(series.coverUrl || series.cover || ''),
    subtitle: [series.author, series.artist].filter(Boolean).join(' · ') || undefined,
    contentRating: ContentRating.EVERYONE,
  }
}

export function chaptersFromSeries(
  series: SeriesDto,
  sourceManga: SourceManga
): Chapter[] {
  const contentId = sourceManga.mangaId
  const chapters: Chapter[] = []

  for (const [chapterNum, chapter] of Object.entries(series.chapters ?? {})) {
    const volume = volumeText(chapter.volume)
    const volumeNumber =
      volume != null && !Number.isNaN(Number(volume)) ? Number(volume) : undefined
    const number = Number.parseFloat(chapterNum)
    const titleParts = [
      volume ? `Vol.${volume}` : undefined,
      `Ch.${chapterNum}`,
      chapter.title?.trim() ? chapter.title.trim() : undefined,
    ].filter(Boolean)

    for (const [groupNum, groupValue] of Object.entries(chapter.groups ?? {})) {
      const release = chapter.release_date?.[groupNum]
      const releaseSeconds =
        typeof release === 'number'
          ? release
          : typeof release === 'string' && release.trim()
            ? Number(release)
            : undefined

      const chapterId = Array.isArray(groupValue)
        ? `${seriesPath(contentId)}/${chapterNum}/${groupNum}`
        : typeof groupValue === 'string'
          ? groupValue
          : pageSrc(groupValue)

      const groupName = series.groups?.[groupNum]

      chapters.push({
        chapterId: chapterId.startsWith('http')
          ? chapterId
          : chapterId.startsWith('/')
            ? chapterId
            : `/${chapterId}`,
        sourceManga,
        langCode: 'ENG',
        chapNum: Number.isFinite(number) ? number : -1,
        title: titleParts.join(' - '),
        volume: volumeNumber,
        publishDate:
          releaseSeconds != null && Number.isFinite(releaseSeconds)
            ? new Date(releaseSeconds * 1000)
            : new Date(0),
        sortingIndex: 0,
        ...(groupName ? { additionalInfo: { scanlationGroup: groupName } } : {}),
      })
    }
  }

  chapters.sort((a, b) => b.chapNum - a.chapNum)
  chapters.forEach((chapter, index) => {
    chapter.sortingIndex = index
  })
  return chapters
}

/** Inline page arrays are stored under chapterId `/read/source/slug/chapter/group`. */
export function isInlineChapterId(chapterId: string): boolean {
  return !chapterId.includes('/chapter/') && !chapterId.includes('/proxy/')
}
