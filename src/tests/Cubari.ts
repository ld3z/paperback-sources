import { type TestLogger } from '@paperback/types'
import { Cubari, parseExternalUrl } from '../Cubari/main.js'
import { clearHistory, loadHistory, recordSeries, setPinned } from '../Cubari/history.js'
import { CubariInterceptor } from '../Cubari/interceptor.js'
import type { SeriesDto } from '../Cubari/model.js'
import {
  absoluteUrl,
  chaptersFromSeries,
  cleanDescription,
  contentIdFromPath,
  mangaInfoFromSeries,
  pageSrc,
  parseStatus,
  seriesApiPath,
  volumeText,
} from '../Cubari/parsers.js'
import sourceInfo from '../Cubari/pbconfig.js'
import { CubariSettingsForm } from '../Cubari/settings.js'
import { mangaIdsOf, mockRequests, pagesOf } from './mock.js'
import { TestSuite, registerDefaultTests } from './suite.js'
import { assert, assertEqual } from './unit.js'

const SERIES: SeriesDto = {
  title: 'Example Series',
  author: 'Author A',
  artist: 'Artist B',
  description: 'A short synopsis.\nStatus: Completed\nTags: Action, Fantasy',
  coverUrl: '/static/cover.jpg',
  groups: { '1': 'Scan Group' },
  chapters: {
    '1': {
      volume: '1',
      title: 'The Beginning',
      groups: { '1': ['/pages/1.jpg', { src: '//cdn.example/2.jpg' }] },
      release_date: { '1': 1700000000 },
    },
    '2': {
      volume: 'Uncategorized',
      title: 'Next',
      groups: { '1': '/read/api/custom/chapter/5' },
      release_date: { '1': 1700100000 },
    },
  },
}

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite('Cubari tests', logger)

  registerDefaultTests(suite, Cubari, sourceInfo, {
    searchResultsProviding: false,
    mangaProviding: false,
    chapterProviding: false,
  })

  suite.test('parsers: paths, urls, status and volumes', async () => {
    assertEqual(
      contentIdFromPath('/read/mangadex/example-series/chapter/12'),
      'mangadex/example-series',
      'contentIdFromPath'
    )
    assertEqual(
      seriesApiPath('mangadex/example-series'),
      '/read/api/mangadex/series/example-series/',
      'seriesApiPath'
    )
    let threw = false
    try {
      seriesApiPath('example-series')
    } catch {
      threw = true
    }
    assert(threw, 'seriesApiPath should reject an id without a source and slug')

    assertEqual(absoluteUrl('/image.jpg'), 'https://cubari.moe/image.jpg', 'absoluteUrl root-relative')
    assertEqual(
      absoluteUrl('//cdn.example/image.jpg'),
      'https://cdn.example/image.jpg',
      'absoluteUrl protocol-relative'
    )
    assertEqual(
      absoluteUrl('https://cdn.example/image.jpg'),
      'https://cdn.example/image.jpg',
      'absoluteUrl absolute'
    )
    assertEqual(pageSrc('/page.jpg'), 'https://cubari.moe/page.jpg', 'pageSrc string')
    assertEqual(
      pageSrc({ src: '//cdn.example/page.jpg' }),
      'https://cdn.example/page.jpg',
      'pageSrc object'
    )
    threw = false
    try {
      pageSrc({ src: 42 })
    } catch {
      threw = true
    }
    assert(threw, 'pageSrc should reject an invalid entry')

    const description = SERIES.description
    assertEqual(parseStatus(description), 'Completed', 'parseStatus')
    assertEqual(cleanDescription(description), 'A short synopsis.', 'cleanDescription')
    assertEqual(volumeText(null), undefined, 'volumeText null')
    assertEqual(volumeText('Uncategorized'), undefined, 'volumeText uncategorized')
    assertEqual(volumeText(2), '2', 'volumeText number')
  })

  suite.test('parsers: external urls and chapter mapping', async () => {
    assertEqual(
      parseExternalUrl('https://imgur.com/a/AbC123'),
      { source: 'imgur', slug: 'AbC123' },
      'imgur url'
    )
    assertEqual(
      parseExternalUrl('https://www.reddit.com/gallery/xyz789'),
      { source: 'reddit', slug: 'xyz789' },
      'reddit url'
    )
    assertEqual(
      parseExternalUrl('https://imgchest.com/p/abc'),
      { source: 'imgchest', slug: 'abc' },
      'imgchest url'
    )
    assertEqual(
      parseExternalUrl('https://catbox.moe/c/c123'),
      { source: 'catbox', slug: 'c123' },
      'catbox url'
    )
    assertEqual(
      parseExternalUrl('https://cubari.moe/read/gist/abc123/'),
      { source: 'gist', slug: 'abc123' },
      'cubari url'
    )
    assertEqual(
      parseExternalUrl('https://raw.githubusercontent.com/user/repo/main/series.json')?.source,
      'gist',
      'github raw url'
    )
    assertEqual(parseExternalUrl('https://example.com/not-cubari'), null, 'unsupported url')

    const sourceManga = {
      mangaId: 'imgur/AbC123',
      mangaInfo: mangaInfoFromSeries(SERIES, 'imgur/AbC123'),
    }
    const chapters = chaptersFromSeries(SERIES, sourceManga)
    assertEqual(chapters.length, 2, 'chapter count')
    assertEqual(
      chapters.map((c) => c.chapterId),
      ['/read/api/custom/chapter/5', '/read/imgur/AbC123/1/1'],
      'chapter ids'
    )
    assertEqual(chapters.map((c) => c.chapNum), [2, 1], 'chapter numbers')
    assertEqual(chapters.map((c) => c.sortingIndex), [0, 1], 'chapter sortingIndex')
    assertEqual(chapters[1]?.volume, 1, 'chapter volume')
    assertEqual(chapters[1]?.title, 'Vol.1 - Ch.1 - The Beginning', 'chapter title')
    assertEqual(chapters[0]?.additionalInfo?.['scanlationGroup'], 'Scan Group', 'scanlation group')
  })

  suite.test('history: record, pin and clear', async () => {
    clearHistory()
    recordSeries({ id: 'imgur/AbC123', title: 'Example Series', cover: '', subtitle: 'Author A' })
    recordSeries({ id: 'reddit/xyz', title: 'Other', cover: '' })
    assertEqual(
      loadHistory().map((x) => x.id),
      ['reddit/xyz', 'imgur/AbC123'],
      'history order'
    )

    setPinned('imgur/AbC123', true)
    assertEqual(
      loadHistory().find((x) => x.id === 'imgur/AbC123')?.pinned,
      true,
      'pinned flag'
    )
    clearHistory()
    assertEqual(loadHistory(), [], 'history cleared')
  })

  suite.test('interceptor: referer for external images', async () => {
    const interceptor = new CubariInterceptor('test')
    const result = await interceptor.interceptRequest({
      url: 'https://i.imgur.com/page.jpg',
      method: 'GET',
      headers: { Accept: 'image/jpeg' },
    })
    assertEqual(result.headers?.['Referer'], 'https://cubari.moe/', 'referer')
    assertEqual(result.headers?.['Accept-Language'], 'en-US,en;q=0.9', 'accept-language')
  })

  suite.test('extension: search, details, chapters and pages', async () => {
    clearHistory()
    const mock = mockRequests((request) => {
      if (request.url.endsWith('/read/api/custom/chapter/5')) {
        return { status: 200, body: ['https://cdn.example/chapter5/1.jpg'] }
      }
      if (request.url.includes('/read/api/')) return { status: 200, body: SERIES }
      return { status: 404, body: 'Not found' }
    })

    try {
      const search = await Cubari.getSearchResults({
        title: 'https://imgur.com/a/AbC123',
      })
      assertEqual(search.items.length, 1, 'search result count')
      assertEqual(search.items[0]?.mangaId, 'imgur/AbC123', 'search result id')
      assertEqual(search.items[0]?.title, 'Example Series', 'search result title')

      const sourceManga = await Cubari.getMangaDetails('imgur/AbC123')
      const info = sourceManga.mangaInfo
      assertEqual(info.primaryTitle, 'Example Series', 'primaryTitle')
      assertEqual(info.synopsis, 'A short synopsis.', 'synopsis')
      assertEqual(info.status, 'Completed', 'status')
      assertEqual(info.thumbnailUrl, 'https://cubari.moe/static/cover.jpg', 'thumbnailUrl')
      assertEqual(
        info.tagGroups?.[0]?.tags.map((t) => t.title),
        ['Action', 'Fantasy'],
        'tags'
      )
      assertEqual(info.extras?.[0]?.type, 'staff', 'extras type')

      const chapters = await Cubari.getChapters(sourceManga)
      assertEqual(chapters.length, 2, 'chapter count')

      assertEqual(
        pagesOf(await Cubari.getChapterDetails(chapters[1]!)),
        ['https://cubari.moe/pages/1.jpg', 'https://cdn.example/2.jpg'],
        'inline chapter pages'
      )
      assertEqual(
        pagesOf(await Cubari.getChapterDetails(chapters[0]!)),
        ['https://cdn.example/chapter5/1.jpg'],
        'external chapter pages'
      )
    } finally {
      mock.restore()
    }
  })

  suite.test('extension: discover, history search and settings', async () => {
    clearHistory()
    recordSeries({ id: 'imgur/AbC123', title: 'Example Series', cover: '' })
    recordSeries({ id: 'reddit/xyz', title: 'Other', cover: '' })
    setPinned('imgur/AbC123', true)

    const sections = await Cubari.getDiscoverSections()
    assertEqual(sections.map((s) => s.id), ['pinned', 'history'], 'discover sections')
    const pinned = await Cubari.getDiscoverSectionItems(sections[0]!)
    assertEqual(mangaIdsOf(pinned.items), ['imgur/AbC123'], 'pinned items')
    assertEqual(pinned.items[0]?.type, 'simpleCarouselItem', 'discover item type')
    const history = await Cubari.getDiscoverSectionItems(sections[1]!)
    assertEqual(mangaIdsOf(history.items), ['reddit/xyz'], 'history items')

    const all = await Cubari.getSearchResults({ title: '' })
    assertEqual(all.items.length, 2, 'empty search history count')
    const filtered = await Cubari.getSearchResults({ title: 'example' })
    assertEqual(filtered.items.map((i) => i.mangaId), ['imgur/AbC123'], 'filtered history')
    const empty = await Cubari.getSearchResults({ title: 'no match' })
    assertEqual(empty.items, [], 'unmatched search')

    let threw = false
    try {
      await Cubari.getSearchResults({ title: 'cubari:' })
    } catch (error) {
      threw = true
      assert(String(error).includes('Paste a Cubari'), 'unexpected invalid query error')
    }
    assert(threw, 'invalid cubari: query should throw')

    const rows = new CubariSettingsForm().getSections()[0]?.items ?? []
    assert(rows.some((r) => r.type === 'toggleRow'), 'settings should include pin toggles')
    assert(rows.some((r) => r.type === 'buttonRow'), 'settings should include clear button')
  })

  await suite.run()
}
