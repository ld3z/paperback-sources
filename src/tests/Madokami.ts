import { type TestLogger } from '@paperback/types'
import { BASE_URL, LOGGED_OUT_MESSAGE } from '../Madokami/constants.js'
import { MadokamiAuthInterceptor } from '../Madokami/interceptor.js'
import { Madokami } from '../Madokami/main.js'
import {
  parseChapterNumbers,
  parseChapters,
  parseContent,
  parseCover,
  parseDate,
  parseItems,
  parsePages,
} from '../Madokami/parsers.js'
import sourceInfo from '../Madokami/pbconfig.js'
import {
  clearCredentials,
  getAuthHeader,
  getCredentials,
  MadokamiSettingsForm,
  setCredentials,
} from '../Madokami/settings.js'
import { basicAuthHeader, detailsPath, safeDecode, titleFromPath } from '../Madokami/utils.js'
import { imageUrlsOf, mockRequests, pagesOf } from './mock.js'
import { TestSuite, registerDefaultTests } from './suite.js'
import { assert, assertEqual } from './unit.js'

const RECENT_HTML = `
<table class="mobile-files-table"><tbody>
  <tr><td><a href="/Manga/A/A0/A001/Example%20Series">Example Series.cbz</a></td><td>1 MB</td></tr>
  <tr><td><a href="/Manga/A/A0/A001/Example%20Series">Duplicate.cbz</a></td><td>1 MB</td></tr>
  <tr><td><a rel="nofollow" href="/ignore">Ignore</a></td></tr>
  <tr><td><a href="/Manga/B/B0/B001/Another">Another.cbz</a></td><td>1 MB</td></tr>
</tbody></table>`

const SEARCH_HTML = `
<div class="container"><table><tbody>
  <tr><td><a href="/Manga/A/A0/A001/Example%20Series">Example Series.cbz</a><a href="/other">Other</a></td></tr>
</tbody></table></div>`

const DETAILS_HTML = `
<div class="manga-info">
  <span class="title" itemprop="name">Example Series</span>
  <span class="scanstatus">Yes</span>
  <img itemprop="image" src="/covers/example.jpg" />
  <p class="staff"><a itemprop="author">Author A</a></p>
  <div class="genres"><a itemprop="genre">Action</a><a itemprop="genre">Ecchi</a></div>
</div>`

const CHAPTERS_HTML = `
<span class="title" itemprop="name">Example Series</span>
<table id="index-table"><tbody>
  <tr><td><a>Example Series c010.cbz</a></td><td>1 MB</td><td>5 minutes ago</td><td><a href="/reader/Manga/A/A0/A001/Example%20Series/c010.cbz">Read</a></td></tr>
  <tr><td><a>Example Series v01 c001-008.zip</a></td><td>10 MB</td><td>2024-01-02 12:30</td><td><a href="/reader/Manga/A/A0/A001/Example%20Series/v01.zip">Read</a></td></tr>
</tbody></table>`

const READER_HTML = `<div id="reader" data-path="/Manga/A/A0/A001/Example Series" data-files='["Page 1.jpg","Page 2.jpg"]'></div>`

function siteMock() {
  return mockRequests((request) => {
    const url = request.url
    if (url === `${BASE_URL}/`) return { status: 200, body: '<html></html>' }
    if (url === `${BASE_URL}/recent`) return { status: 200, body: RECENT_HTML }
    if (url.startsWith(`${BASE_URL}/search?q=`))
      return { status: 200, body: SEARCH_HTML }
    if (url.startsWith(`${BASE_URL}/reader/`))
      return { status: 200, body: READER_HTML }
    if (url.includes('!chapter-1'))
      return { status: 200, body: CHAPTERS_HTML }
    if (url.includes('/Manga/A/A0/A001/'))
      return { status: 200, body: DETAILS_HTML }
    return { status: 404, body: 'Not found' }
  })
}

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite('Madokami tests', logger)

  registerDefaultTests(suite, Madokami, sourceInfo, {
    searchResultsProviding: false,
    mangaProviding: false,
    chapterProviding: false,
  })

  suite.test('utils: paths and basic auth', async () => {
    assertEqual(basicAuthHeader('user', 'password'), 'Basic dXNlcjpwYXNzd29yZA==', 'basicAuthHeader')
    assertEqual(basicAuthHeader('reader', 'manga'), 'Basic cmVhZGVyOm1hbmdh', 'basicAuthHeader unicode-safe')
    assertEqual(safeDecode('Example%20Title'), 'Example Title', 'safeDecode')
    assertEqual(safeDecode('Broken%ZZ'), 'Broken%ZZ', 'safeDecode malformed')
    assertEqual(
      titleFromPath('/Manga/A/A0/A001/Example%20Title'),
      'Example Title',
      'titleFromPath'
    )
    assertEqual(
      detailsPath('/Manga/A/A0/A001/Example/!chapter-1'),
      '/Manga/A/A0/A001/Example',
      'detailsPath nested manga'
    )
    assertEqual(
      detailsPath('/Raws/Author/Series/!volume-1'),
      '/Raws/Author/Series',
      'detailsPath raws'
    )
    assertEqual(
      detailsPath('/Manga/A/A0/A001/Example'),
      '/Manga/A/A0/A001/Example',
      'detailsPath unchanged'
    )
  })

  suite.test('parsers: listings, cover, content and reader', async () => {
    assertEqual(
      parseItems(RECENT_HTML, 'a').map(({ mangaId, title }) => ({ mangaId, title })),
      [
        { mangaId: '/Manga/A/A0/A001/Example%20Series', title: 'Example Series' },
        { mangaId: '/ignore', title: 'ignore' },
        { mangaId: '/Manga/B/B0/B001/Another', title: 'Another' },
      ],
      'parseItems deduplication'
    )
    assertEqual(
      parseCover(DETAILS_HTML),
      'https://manga.madokami.al/covers/example.jpg',
      'parseCover'
    )
    const info = parseContent(DETAILS_HTML, '/Manga/A/A0/A001/Example%20Series')
    assertEqual(info.primaryTitle, 'Example Series', 'primaryTitle')
    assertEqual(info.status, 'Completed', 'status')
    assertEqual(info.thumbnailUrl, 'https://manga.madokami.al/covers/example.jpg', 'thumbnailUrl')
    assertEqual(info.contentRating, 'MATURE', 'contentRating')
    assertEqual(
      info.tagGroups?.[0]?.tags.map((t) => t.title),
      ['Action', 'Ecchi'],
      'genres'
    )
    assertEqual(info.extras?.[0]?.type, 'staff', 'extras type')

    assertEqual(
      parsePages(READER_HTML),
      [
        'https://manga.madokami.al/reader/image?path=%2FManga%2FA%2FA0%2FA001%2FExample%20Series&file=Page%201.jpg',
        'https://manga.madokami.al/reader/image?path=%2FManga%2FA%2FA0%2FA001%2FExample%20Series&file=Page%202.jpg',
      ],
      'parsePages'
    )
    let threw = false
    try {
      parsePages('<div id="reader"></div>')
    } catch {
      threw = true
    }
    assert(threw, 'parsePages should reject incomplete reader metadata')
  })

  suite.test('parsers: chapter numbers, dates and chapters', async () => {
    assertEqual(
      parseChapterNumbers('Series v01 c001-008.zip', 'Series'),
      { number: 8, volume: 1 },
      'chapter range'
    )
    assertEqual(
      parseChapterNumbers('Series c010.cbz', 'Series'),
      { number: 10, volume: undefined },
      'single chapter'
    )
    assertEqual(parseDate('2024-01-02 12:30')?.getFullYear(), 2024, 'absolute date')
    assert(parseDate('5 minutes ago') instanceof Date, 'relative date')

    const sourceManga = {
      mangaId: '/Manga/A/A0/A001/Example%20Series',
      mangaInfo: parseContent(DETAILS_HTML, '/Manga/A/A0/A001/Example%20Series'),
    }
    const chapters = parseChapters(CHAPTERS_HTML, sourceManga)
    assertEqual(chapters.length, 2, 'chapter count')
    assertEqual(chapters.map((c) => c.chapNum), [8, 10], 'chapter numbers')
    assertEqual(chapters.map((c) => c.sortingIndex), [0, 1], 'chapter sortingIndex')
    assertEqual(
      chapters[1]?.chapterId,
      '/reader/Manga/A/A0/A001/Example%20Series/c010.cbz',
      'chapter id'
    )
    assertEqual(chapters[0]?.volume, 1, 'chapter volume')
  })

  suite.test('settings and interceptor: credentials and auth header', async () => {
    clearCredentials()
    assertEqual(getCredentials(), null, 'cleared credentials')
    assertEqual(getAuthHeader(), null, 'cleared auth header')

    const form = new MadokamiSettingsForm()
    assertEqual(form.requiresExplicitSubmission, true, 'requiresExplicitSubmission')
    assert(form.getSections()[0]?.items.some((i) => i.type === 'inputRow'), 'expected input rows')
    form.username = 'user'
    form.password = 'password'

    const unauthorized = mockRequests(() => ({ status: 401, body: '' }))
    try {
      let threw = false
      try {
        await form.formDidSubmit()
      } catch (error) {
        threw = true
        assert(
          String(error).includes('Invalid Madokami username or password'),
          'unexpected invalid credentials error'
        )
      }
      assert(threw, 'formDidSubmit should reject 401')
    } finally {
      unauthorized.restore()
    }

    const mock = siteMock()
    try {
      await form.formDidSubmit()
      assertEqual(getCredentials(), { username: 'user', password: 'password' }, 'saved credentials')
      assertEqual(getAuthHeader(), 'Basic dXNlcjpwYXNzd29yZA==', 'auth header')
    } finally {
      mock.restore()
    }

    const interceptor = new MadokamiAuthInterceptor('test')
    const authed = await interceptor.interceptRequest({
      url: `${BASE_URL}/reader/image?path=test`,
      method: 'GET',
      headers: {},
    })
    assertEqual(authed.headers?.['Authorization'], 'Basic dXNlcjpwYXNzd29yZA==', 'site auth')
    const external = await interceptor.interceptRequest({
      url: 'https://example.com/image.jpg',
      method: 'GET',
      headers: {},
    })
    assertEqual(external.headers?.['Authorization'], undefined, 'external auth')

    await form.signOut()
    assertEqual(getCredentials(), null, 'signOut')
  })

  suite.test('extension: search, discover, details, chapters and pages', async () => {
    setCredentials({ username: 'user', password: 'password' })
    const mock = siteMock()
    try {
      const search = await Madokami.getSearchResults({ title: 'Example' }, undefined)
      assertEqual(search.items.length, 1, 'search result count')
      assertEqual(search.items[0]?.mangaId, '/Manga/A/A0/A001/Example%20Series', 'search result id')
      assertEqual(
        search.items[0]?.imageUrl,
        'https://manga.madokami.al/covers/example.jpg',
        'search result cover'
      )
      assertEqual(search.items[0]?.contentRating, 'SAFE', 'search result rating')

      const sections = await Madokami.getDiscoverSections()
      assertEqual(sections.map((s) => s.id), ['recent'], 'discover sections')
      const discover = await Madokami.getDiscoverSectionItems(sections[0]!, undefined)
      assertEqual(discover.items.length, 2, 'discover item count')
      assertEqual(discover.items[0]?.type, 'simpleCarouselItem', 'discover item type')
      assertEqual(
        imageUrlsOf(discover.items),
        ['https://manga.madokami.al/covers/example.jpg', ''],
        'discover covers'
      )

      const sourceManga = await Madokami.getMangaDetails(
        '/Manga/A/A0/A001/Example%20Series/!chapter-1'
      )
      assertEqual(sourceManga.mangaInfo.primaryTitle, 'Example Series', 'manga title')
      const chapters = await Madokami.getChapters(sourceManga)
      assertEqual(chapters.length, 2, 'chapter count')
      const pages = pagesOf(await Madokami.getChapterDetails(chapters[1]!))
      assertEqual(pages.length, 2, 'page count')
      assert(String(pages[0]).includes('reader/image?path='), 'page URL should point to reader')
    } finally {
      mock.restore()
      clearCredentials()
    }
  })

  suite.test('extension: logged out error', async () => {
    const mock = mockRequests(() => ({ status: 401, body: '' }))
    try {
      let threw = false
      try {
        await Madokami.getSearchResults({ title: '' }, undefined)
      } catch (error) {
        threw = true
        assert(String(error).includes(LOGGED_OUT_MESSAGE), 'unexpected logged out error')
      }
      assert(threw, '401 should surface logged out error')
    } finally {
      mock.restore()
    }
  })

  await suite.run()
}
