import { parentPort, workerData } from 'worker_threads'

import { unified } from 'unified'
import rehypeParse from 'rehype-parse'
import { select, selectAll } from 'hast-util-select'
import { toText } from 'hast-util-to-text'
import { is } from 'unist-util-is'
import { readSync } from 'to-vfile'

function findArticleWithMarkdown(articles) {
  for (let i = 0; i < articles.length; i++) {
    let markdown = select('.markdown', articles[i])
    if (markdown) {
      return [markdown, articles[i]];
    }
  }
  return [null, null];
}

// Build search data for a html
function* scanDocuments({ path, url }) {
  let vfile
  try {
    vfile = readSync(path)
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`docusaurus-lunr-search:: unable to read file ${path}`)
      console.error(e)
    }
    return
  }

  const hast = unified().use(rehypeParse, { emitParseErrors: false }).parse(vfile)

  const articles = selectAll('article', hast)
  if (!articles) {
    return
  }

  const [markdown, article] = findArticleWithMarkdown(articles)
  if (!markdown) {
    return
  }

  const pageTitleElement = select('h1', article)
  if (!pageTitleElement) {
    return
  }
  const pageTitle = toText(pageTitleElement)
  const { sectionHeaders, intro } = getSectionHeaders(markdown, pageTitleElement)

  const keywords = selectAll('meta[name="keywords"]', hast)
    .reduce((acc, metaNode) => {
      if (metaNode.properties.content) {
        return acc.concat(metaNode.properties.content.replace(/,/g, ' '))
      }
      return acc
    }, [])
    .join(' ')

  let version = null
  if (workerData.loadedVersions) {
    const docsearchVersionElement = select(
      'meta[name="docsearch:version"]',
      hast
    )

    version = docsearchVersionElement
      ? workerData.loadedVersions[docsearchVersionElement.properties.content]
      : null
  }

  yield {
    title: pageTitle,
    type: 0,
    sectionRef: '#',
    url,
    content: sectionHeaders.length === 0 ? getContent(markdown) : intro,
    keywords,
    version
  }

  for (const sectionDesc of sectionHeaders) {
    const { title, content, ref, tagName } = sectionDesc
    yield {
      title,
      type: 1,
      pageTitle,
      url: ref ? `${url}#${ref}` : url,
      content,
      version,
      tagName
    }
  }
}

function getContent(element) {
  return toText(element)
    .replace(/\s\s+/g, ' ')
    .replace(/(\r\n|\n|\r)/gm, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function getSectionHeaders(element, pageTitleElement) {
  const isHeadingNodeTest = ({ tagName }) =>
    ['h2', 'h3', 'h4', 'h5', 'h6'].includes(tagName)
  const shouldIndexChildrenTest = ({ properties }) =>
    properties && properties.dataSearchChildren

  const headerDocs = []
  const page = { content: '' }

  const trackHeadingNode = (node) => {
    const ref = select('.anchor', node)
    const deep = ['h4', 'h5', 'h6'].includes(node.tagName)
    const searchDoc = {
      title: toText(node).replace(/^#+/, '').replace(/#$/, ''),
      ref: deep
        ? ref?.properties.id || node.properties.id
        : ref ? ref.properties.id : '#',
      tagName: node.tagName || '#',
      content: ''
    }
    headerDocs.push(searchDoc)
    return searchDoc;
  }

  function traverseNodeAndIndex(
    element,
    isIndexingChildren = false,
    searchDoc = page
  ) {


    for (const node of element.children) {
      if (is(node, isHeadingNodeTest)) {
        searchDoc = trackHeadingNode(node)
      } else if (is(node, shouldIndexChildrenTest)) {
        traverseNodeAndIndex(node, true, searchDoc)
      } else if (isIndexingChildren && node.children && node.tagName !== 'p') {
        traverseNodeAndIndex(node, true, searchDoc)
      } else if (node.tagName === 'header' && searchDoc === page) {
        const children = node.children.filter((child) => child !== pageTitleElement)
        page.content += `${getContent({ ...node, children })} `
      } else if (node !== pageTitleElement) {
        searchDoc.content +=  `${getContent(node)} `
      }
    }
  }

  traverseNodeAndIndex(element)

  return { sectionHeaders: headerDocs, intro: page.content }
}

function processFile(file) {
  let scanned = 0
  for (const doc of scanDocuments(file)) {
    scanned = 1
    parentPort.postMessage([true, doc])
  }
  parentPort.postMessage([null, scanned])
}

parentPort.on('message', (maybeFile) => {
  if (maybeFile) {
    processFile(maybeFile)
  } else {
    parentPort.close()
  }
})
