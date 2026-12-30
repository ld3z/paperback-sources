import { type TestLogger } from '@paperback/types'
import { expect } from 'chai'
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
    expect(contentIdFromPath('/read/mangadex/example-series/chapter/12')).to.equal(
      'mangadex/example-series'
    )
    expect(seriesApiPath('mangadex/example-series')).to.equal(
      '/read/api/mangadex/series/example-series/'
    )
    expect(() => seriesApiPath('example-series')).to.throw(
      /Invalid Cubari content id/
    )
    expect(absoluteUrl('/image.jpg')).to.equal('https://cubari.moe/image.jpg')
    expect(absoluteUrl('//cdn.example/image.jpg')).to.equal(
      'https://cdn.example/image.jpg'
    )
    expect(absoluteUrl('https://cdn.example/image.jpg')).to.equal(
      'https://cdn.example/image.jpg'
    )
    expect(pageSrc('/page.jpg')).to.equal('https://cubari.moe/page.jpg')
    expect(pageSrc({ src: '//cdn.example/page.jpg' })).to.equal(
      'https://cdn.example/page.jpg'
    )
    expect(() => pageSrc({ src: 42 })).to.throw(/Invalid Cubari page entry/)

    const description = SERIES.description
    expect(parseStatus(description)).to.equal('Completed')
    expect(cleanDescription(description)).to.equal('A short synopsis.')
    expect(volumeText(null)).to.equal(undefined)
    expect(volumeText('Uncategorized')).to.equal(undefined)
    expect(volumeText(2)).to.equal('2')
  })

  suite.test('parsers: external urls and chapter mapping', async () => {
    expect(parseExternalUrl('https://imgur.com/a/AbC123')).to.deep.equal({
      source: 'imgur',
      slug: 'AbC123',
    })
    expect(parseExternalUrl('https://www.reddit.com/gallery/xyz789')).to.deep.equal({
      source: 'reddit',
      slug: 'xyz789',
    })
    expect(parseExternalUrl('https://imgchest.com/p/abc')).to.deep.equal({
      source: 'imgchest',
      slug: 'abc',
    })
    expect(parseExternalUrl('https://catbox.moe/c/c123')).to.deep.equal({
      source: 'catbox',
      slug: 'c123',
    })
    expect(parseExternalUrl('https://cubari.moe/read/gist/abc123/')).to.deep.equal({
      source: 'gist',
      slug: 'abc123',
    })
    expect(
      parseExternalUrl('https://raw.githubusercontent.com/user/repo/main/series.json')
    ).to.have.property('source', 'gist')
    expect(parseExternalUrl('https://example.com/not-cubari')).to.equal(null)

    const sourceManga = {
      mangaId: 'imgur/AbC123',
      mangaInfo: mangaInfoFromSeries(SERIES, 'imgur/AbC123'),
    }
    const chapters = chaptersFromSeries(SERIES, sourceManga)
    expect(chapters).to.have.length(2)
    expect(chapters.map((c) => c.chapterId)).to.deep.equal([
      '/read/api/custom/chapter/5',
      '/read/imgur/AbC123/1/1',
    ])
    expect(chapters.map((c) => c.chapNum)).to.deep.equal([2, 1])
    expect(chapters.map((c) => c.sortingIndex)).to.deep.equal([0, 1])
    expect(chapters[1]?.volume).to.equal(1)
    expect(chapters[1]?.title).to.equal('Vol.1 - Ch.1 - The Beginning')
    expect(chapters[0]?.additionalInfo?.['scanlationGroup']).to.equal('Scan Group')
  })

  suite.test('history: record, pin and clear', async () => {
    clearHistory()
    recordSeries({ id: 'imgur/AbC123', title: 'Example Series', cover: '', subtitle: 'Author A' })
    recordSeries({ id: 'reddit/xyz', title: 'Other', cover: '' })
    expect(loadHistory().map((x) => x.id)).to.deep.equal(['reddit/xyz', 'imgur/AbC123'])

    setPinned('imgur/AbC123', true)
    expect(loadHistory().find((x) => x.id === 'imgur/AbC123')?.pinned).to.equal(true)
    clearHistory()
    expect(loadHistory()).to.be.empty
  })

  suite.test('interceptor: referer for external images', async () => {
    const interceptor = new CubariInterceptor('test')
    const result = await interceptor.interceptRequest({
      url: 'https://i.imgur.com/page.jpg',
      method: 'GET',
      headers: { Accept: 'image/jpeg' },
    })
    expect(result.headers?.['Referer']).to.equal('https://cubari.moe/')
    expect(result.headers?.['Accept-Language']).to.equal('en-US,en;q=0.9')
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
      expect(search.items).to.have.length(1)
      expect(search.items[0]?.mangaId).to.equal('imgur/AbC123')
      expect(search.items[0]?.title).to.equal('Example Series')

      const sourceManga = await Cubari.getMangaDetails('imgur/AbC123')
      expect(sourceManga.mangaInfo.primaryTitle).to.equal('Example Series')
      expect(sourceManga.mangaInfo.synopsis).to.equal('A short synopsis.')
      expect(sourceManga.mangaInfo.status).to.equal('Completed')
      expect(sourceManga.mangaInfo.thumbnailUrl).to.equal(
        'https://cubari.moe/static/cover.jpg'
      )
      expect(sourceManga.mangaInfo.tagGroups?.[0]?.tags.map((t) => t.title)).to.deep.equal([
        'Action',
        'Fantasy',
      ])
      expect(sourceManga.mangaInfo.extras?.[0]?.type).to.equal('staff')

      const chapters = await Cubari.getChapters(sourceManga)
      expect(chapters).to.have.length(2)

      const inlineDetails = await Cubari.getChapterDetails(chapters[1]!)
      expect(pagesOf(inlineDetails)).to.deep.equal([
        'https://cubari.moe/pages/1.jpg',
        'https://cdn.example/2.jpg',
      ])
      const externalDetails = await Cubari.getChapterDetails(chapters[0]!)
      expect(pagesOf(externalDetails)).to.deep.equal([
        'https://cdn.example/chapter5/1.jpg',
      ])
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
    expect(sections.map((s) => s.id)).to.deep.equal(['pinned', 'history'])
    const pinned = await Cubari.getDiscoverSectionItems(sections[0]!)
    expect(mangaIdsOf(pinned.items)).to.deep.equal(['imgur/AbC123'])
    expect(pinned.items[0]?.type).to.equal('simpleCarouselItem')
    const history = await Cubari.getDiscoverSectionItems(sections[1]!)
    expect(mangaIdsOf(history.items)).to.deep.equal(['reddit/xyz'])

    const all = await Cubari.getSearchResults({ title: '' })
    expect(all.items).to.have.length(2)
    const filtered = await Cubari.getSearchResults({ title: 'example' })
    expect(filtered.items.map((i) => i.mangaId)).to.deep.equal(['imgur/AbC123'])
    const empty = await Cubari.getSearchResults({ title: 'no match' })
    expect(empty.items).to.be.empty

    try {
      await Cubari.getSearchResults({ title: 'cubari:' })
      expect.fail('Expected invalid cubari: query to throw')
    } catch (error) {
      expect(String(error)).to.include('Paste a Cubari')
    }

    const form = new CubariSettingsForm()
    const rows = form.getSections()[0]?.items ?? []
    expect(rows.map((r) => r.type)).to.include('toggleRow')
    expect(rows.map((r) => r.type)).to.include('buttonRow')
  })

  await suite.run()
}
