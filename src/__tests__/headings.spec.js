import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import lunr from 'lunr'
import plugin from '../index.js'

describe('heading search', () => {
  it('links deep headings and their content to the matching section', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lunr-'))
    try {
      fs.writeFileSync(
        path.join(outDir, 'guide.html'),
        `<article><div class="markdown">
          <header><h1>Guide</h1><p>Overview</p></header>
          <h4 class="anchor" id="setup">Setup</h4><p>Install</p>
          <h6 id="linux">Linux</h6><p>Penguin</p>
          <h6>Advanced</h6><p>Customization</p>
          <h2 class="anchor" id="usage">Usage</h2><h1>Examples</h1>
          <h3 class="anchor" id="tools">Tools</h3>
          <h4 class="anchor" id="setup-1">Setup</h4><p>Configure</p>
          <h5 class="anchor" id="tips">Tips</h5><p>Shortcuts</p>
        </div></article>`
      )
      await plugin({}, { maxThreads: 1 }).postBuild({
        routesPaths: ['/guide'],
        outDir,
        baseUrl: '/',
        plugins: []
      })

      const read = (name) => JSON.parse(fs.readFileSync(path.join(outDir, name)))
      const { searchDocs } = read('search-doc.json')
      const index = lunr.Index.load(read('lunr-index.json'))
      const urls = (query) =>
        index.search(query).map(({ ref }) => searchDocs[ref].url).sort()

      assert.deepEqual(urls('title:setup'), ['/guide#setup', '/guide#setup-1'])
      assert.deepEqual(urls('install'), ['/guide#setup'])
      assert.deepEqual(urls('penguin'), ['/guide#linux'])
      assert.deepEqual(urls('customization'), ['/guide'])
      assert.deepEqual(urls('configure'), ['/guide#setup-1'])
      assert.deepEqual(urls('shortcuts'), ['/guide#tips'])
      assert.deepEqual(urls('examples'), ['/guide#usage'])
      assert.deepEqual(urls('content:guide'), [])
      assert.deepEqual(urls('overview'), ['/guide'])
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true })
    }
  })
})
