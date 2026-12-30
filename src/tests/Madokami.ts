import { type TestLogger } from '@paperback/types'
import { expect } from 'chai'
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
    expect(basicAuthHeader('user', 'password')).to.equal(
      'Basic dXNlcjpwYXNzd29yZA=='
    )
    expect(basicAuthHeader('reader', 'manga')).to.equal(
      'Basic cmVhZGVyOm1hbmdh'
    )
    expect(safeDecode('Example%20Title')).to.equal('Example Title')
    expect(safeDecode('Broken%ZZ')).to.equal('Broken%ZZ')
    expect(titleFromPath('/Manga/A/A0/A001/Example%20Title')).to.equal(
      'Example Title'
    )
    expect(
      detailsPath('/Manga/A/A0/A001/Example/!chapter-1')
    ).to.equal('/Manga/A/A0/A001/Example')
    expect(detailsPath('/Raws/Author/Series/!volume-1')).to.equal(
      '/Raws/Author/Series'
    )
    expect(detailsPath('/Manga/A/A0/A001/Example')).to.equal(
      '/Manga/A/A0/A001/Example'
    )
  })

  suite.test('parsers: listings, cover, content and reader', async () => {
    const items = parseItems(RECENT_HTML, 'a')
    expect(items.map(({ mangaId, title }) => ({ mangaId, title }))).to.deep.equal([
      { mangaId: '/Manga/A/A0/A001/Example%20Series', title: 'Example Series' },
      { mangaId: '/ignore', title: 'ignore' },
      { mangaId: '/Manga/B/B0/B001/Another', title: 'Another' },
    ])

    expect(parseCover(DETAILS_HTML)).to.equal(
      'https://manga.madokami.al/covers/example.jpg'
    )
    const info = parseContent(DETAILS_HTML, '/Manga/A/A0/A001/Example%20Series')
    expect(info.primaryTitle).to.equal('Example Series')
    expect(info.status).to.equal('Completed')
    expect(info.thumbnailUrl).to.equal('https://manga.madokami.al/covers/example.jpg')
    expect(info.contentRating).to.equal('MATURE')
    expect(info.tagGroups?.[0]?.tags.map((t) => t.title)).to.deep.equal([
      'Action',
      'Ecchi',
    ])
    expect(info.extras?.[0]?.type).to.equal('staff')

    expect(parsePages(READER_HTML)).to.deep.equal([
      'https://manga.madokami.al/reader/image?path=%2FManga%2FA%2FA0%2FA001%2FExample%20Series&file=Page%201.jpg',
      'https://manga.madokami.al/reader/image?path=%2FManga%2FA%2FA0%2FA001%2FExample%20Series&file=Page%202.jpg',
    ])
    expect(() => parsePages('<div id="reader"></div>')).to.throw(
      /Invalid chapter data/
    )
  })

  suite.test('parsers: chapter numbers, dates and chapters', async () => {
    expect(parseChapterNumbers('Series v01 c001-008.zip', 'Series')).to.deep.equal({
      number: 8,
      volume: 1,
    })
    expect(parseChapterNumbers('Series c010.cbz', 'Series')).to.deep.equal({
      number: 10,
      volume: undefined,
    })
    expect(parseDate('2024-01-02 12:30')?.getFullYear()).to.equal(2024)
    expect(parseDate('5 minutes ago')).to.be.instanceOf(Date)

    const sourceManga = {
      mangaId: '/Manga/A/A0/A001/Example%20Series',
      mangaInfo: parseContent(DETAILS_HTML, '/Manga/A/A0/A001/Example%20Series'),
    }
    const chapters = parseChapters(CHAPTERS_HTML, sourceManga)
    expect(chapters).to.have.length(2)
    expect(chapters.map((c) => c.chapNum)).to.deep.equal([8, 10])
    expect(chapters.map((c) => c.sortingIndex)).to.deep.equal([0, 1])
    expect(chapters[1]?.chapterId).to.equal(
      '/reader/Manga/A/A0/A001/Example%20Series/c010.cbz'
    )
    expect(chapters[0]?.volume).to.equal(1)
  })

  suite.test('settings and interceptor: credentials and auth header', async () => {
    clearCredentials()
    expect(getCredentials()).to.equal(null)
    expect(getAuthHeader()).to.equal(null)

    const form = new MadokamiSettingsForm()
    expect(form.requiresExplicitSubmission).to.equal(true)
    expect(form.getSections()[0]?.items.map((i) => i.type)).to.include('inputRow')
    form.username = 'user'
    form.password = 'password'

    const unauthorized = mockRequests(() => ({ status: 401, body: '' }))
    try {
      let failed = false
      try {
        await form.formDidSubmit()
      } catch (error) {
        failed = true
        expect(String(error)).to.include('Invalid Madokami username or password')
      }
      expect(failed).to.equal(true)
    } finally {
      unauthorized.restore()
    }

    const mock = siteMock()
    try {
      await form.formDidSubmit()
      expect(getCredentials()).to.deep.equal({ username: 'user', password: 'password' })
      expect(getAuthHeader()).to.equal('Basic dXNlcjpwYXNzd29yZA==')
    } finally {
      mock.restore()
    }

    const interceptor = new MadokamiAuthInterceptor('test')
    const authed = await interceptor.interceptRequest({
      url: `${BASE_URL}/reader/image?path=test`,
      method: 'GET',
      headers: {},
    })
    expect(authed.headers?.['Authorization']).to.equal(
      'Basic dXNlcjpwYXNzd29yZA=='
    )
    const external = await interceptor.interceptRequest({
      url: 'https://example.com/image.jpg',
      method: 'GET',
      headers: {},
    })
    expect(external.headers?.['Authorization']).to.equal(undefined)

    await form.signOut()
    expect(getCredentials()).to.equal(null)
  })

  suite.test('extension: search, discover, details, chapters and pages', async () => {
    setCredentials({ username: 'user', password: 'password' })
    const mock = siteMock()
    try {
      const search = await Madokami.getSearchResults({ title: 'Example' }, undefined)
      expect(search.items).to.have.length(1)
      expect(search.items[0]?.mangaId).to.equal(
        '/Manga/A/A0/A001/Example%20Series'
      )
      expect(search.items[0]?.imageUrl).to.equal(
        'https://manga.madokami.al/covers/example.jpg'
      )
      expect(search.items[0]?.contentRating).to.equal('SAFE')

      const sections = await Madokami.getDiscoverSections()
      expect(sections.map((s) => s.id)).to.deep.equal(['recent'])
      const discover = await Madokami.getDiscoverSectionItems(
        sections[0]!,
        undefined
      )
      expect(discover.items).to.have.length(2)
      expect(discover.items[0]?.type).to.equal('simpleCarouselItem')
      expect(imageUrlsOf(discover.items)).to.deep.equal([
        'https://manga.madokami.al/covers/example.jpg',
        '',
      ])

      const sourceManga = await Madokami.getMangaDetails(
        '/Manga/A/A0/A001/Example%20Series/!chapter-1'
      )
      expect(sourceManga.mangaInfo.primaryTitle).to.equal('Example Series')
      const chapters = await Madokami.getChapters(sourceManga)
      expect(chapters).to.have.length(2)
      const details = await Madokami.getChapterDetails(chapters[1]!)
      const pages = pagesOf(details)
      expect(pages).to.have.length(2)
      expect(pages[0]).to.include('reader/image?path=')
    } finally {
      mock.restore()
      clearCredentials()
    }
  })

  suite.test('extension: logged out error', async () => {
    const mock = mockRequests(() => ({ status: 401, body: '' }))
    try {
      let failed = false
      try {
        await Madokami.getSearchResults({ title: '' }, undefined)
      } catch (error) {
        failed = true
        expect(String(error)).to.include(LOGGED_OUT_MESSAGE)
      }
      expect(failed).to.equal(true)
    } finally {
      mock.restore()
    }
  })

  await suite.run()
}
