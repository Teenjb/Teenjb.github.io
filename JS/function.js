const header = document.querySelector('.site-header');
const navigation = document.querySelector('#site-navigation');
const menuButton = document.querySelector('.menu-toggle');

if (header && navigation && menuButton) {
  const compactNavigation = window.matchMedia('(max-width: 44rem)');
  const isMenuOpen = () => menuButton.getAttribute('aria-expanded') === 'true';

  function setMenuOpen(open) {
    menuButton.setAttribute('aria-expanded', String(open));
    navigation.classList.toggle('open', open);
  }

  header.classList.add('is-enhanced');
  menuButton.addEventListener('click', () => setMenuOpen(!isMenuOpen()));

  navigation.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || !isMenuOpen() || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    setMenuOpen(false);
    const section = document.getElementById(link.hash.slice(1));
    if (section) {
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isMenuOpen()) return;

    setMenuOpen(false);
    menuButton.focus();
  });

  document.addEventListener('click', (event) => {
    if (isMenuOpen() && !header.contains(event.target)) setMenuOpen(false);
  });

  compactNavigation.addEventListener('change', (event) => {
    if (!event.matches && isMenuOpen()) setMenuOpen(false);
  });
}

document.querySelector('#current-year').textContent = new Date().getFullYear();

const posts = document.querySelector('#medium-posts');
const featuredArticle = document.querySelector('.writing-feature h3 a');
const formatDate = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function canonicalArticleUrl(url) {
  return url.origin + url.pathname;
}

function createPost({ title, url, publishedAt, excerpt, categories = [] }) {
  const address = new URL(url, document.baseURI);
  const date = new Date(publishedAt);
  if (!title || !['https:', 'http:'].includes(address.protocol) || Number.isNaN(date.getTime())) return null;
  if (canonicalArticleUrl(address) === canonicalArticleUrl(new URL(featuredArticle.href))) return null;

  const article = document.createElement('article');
  article.className = 'post';

  const time = document.createElement('time');
  time.dateTime = publishedAt;
  time.textContent = formatDate.format(date);

  const content = document.createElement('div');
  const heading = document.createElement('h3');
  const link = document.createElement('a');
  link.href = address.href;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = title;
  heading.append(link);
  content.append(heading);

  const description = excerpt || categories.join(', ');
  if (description) {
    const summary = document.createElement('p');
    summary.textContent = description;
    content.append(summary);
  }

  article.append(time, content);
  return article;
}

fetch('data/medium-posts.json')
  .then((response) => {
    if (!response.ok) throw new Error('Could not load articles');
    return response.json();
  })
  .then(({ articles }) => {
    if (Array.isArray(articles)) posts.replaceChildren(...articles.map(createPost).filter(Boolean));
  })
  .catch(() => {
    // The featured article and Medium profile are already available in the page.
  });
