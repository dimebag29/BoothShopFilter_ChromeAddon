(() => {
  'use strict';

  const STORAGE_KEY = 'hiddenShops';
  const SHOP_NAME_SELECTOR = '.item-card__shop-name';
  const SHOP_FOLLOW_SELECTOR = '.shop-global-nav__follow-button';
  let hiddenShops = new Set();
  let observer = null;
  let refreshTimer = null;
  let refreshRunning = false;

  function normalizeShopUrl(value) {
    try {
      const url = new URL(String(value).trim());
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      if (!host.endsWith('.booth.pm') || host === 'booth.pm') return null;
      if (host === 'manage.booth.pm') return null;
      return `https://${host}/`;
    } catch (_) {
      return null;
    }
  }

  function getShopUrlFromCard(shopName) {
    const card = findItemCard(shopName);
    const directLink = shopName.closest('a[href]');
    const directUrl = directLink && normalizeShopUrl(directLink.href);
    if (directUrl) return directUrl;

    const scope = card || shopName.parentElement;
    if (!scope) return null;
    for (const link of scope.querySelectorAll('a[href]')) {
      const shopUrl = normalizeShopUrl(link.href);
      if (shopUrl) return shopUrl;
    }

    // ショップ名の外側にリンクが置かれている構造にも対応します。
    let ancestor = shopName.parentElement;
    for (let i = 0; ancestor && i < 4; i++, ancestor = ancestor.parentElement) {
      const link = ancestor.closest('a[href]');
      const shopUrl = link && normalizeShopUrl(link.href);
      if (shopUrl) return shopUrl;
      if (ancestor === card) break;
    }
    return null;
  }

  function findItemCard(shopName) {
    // .item-card__shop-name 自身も "item-card" を含むため、カード本体の
    // .item-card を優先し、見つからない場合はリスト項目を使います。
    return shopName.closest('.item-card') || shopName.closest('li') || shopName.parentElement?.parentElement || shopName.parentElement;
  }

  function getCurrentShopUrl() {
    return normalizeShopUrl(`${location.protocol}//${location.hostname}/`);
  }

  function readHiddenShops() {
    return new Promise((resolve) => {
      chrome.storage.local.get({ [STORAGE_KEY]: [] }, (data) => {
        const urls = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
        hiddenShops = new Set(urls.map(normalizeShopUrl).filter(Boolean));
        resolve(hiddenShops);
      });
    });
  }

  function writeHiddenShops(nextSet) {
    hiddenShops = new Set(nextSet);
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: [...hiddenShops] }, resolve);
    });
  }

  async function setShopHidden(shopUrl, shouldHide) {
    const normalized = normalizeShopUrl(shopUrl);
    if (!normalized) return;
    const next = new Set(hiddenShops);
    if (shouldHide) next.add(normalized);
    else next.delete(normalized);
    await writeHiddenShops(next);
    refreshPage();
  }

  function createButton(label, className, title, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick(event);
    });
    return button;
  }

  function applySearchResults() {
    const shopNames = document.querySelectorAll(SHOP_NAME_SELECTOR);
    for (const shopName of shopNames) {
      const shopUrl = getShopUrlFromCard(shopName);
      if (!shopUrl) continue;
      const card = findItemCard(shopName);
      if (!card) continue;

      const isHidden = hiddenShops.has(shopUrl);
      card.classList.toggle('booth-shop-filter-hidden-card', isHidden);
      card.dataset.boothShopFilterUrl = shopUrl;

      let button = shopName.parentElement?.querySelector(':scope > .booth-shop-filter-hide-button');
      if (!button && !shopName.querySelector('.booth-shop-filter-hide-button')) {
        button = createButton('×', 'booth-shop-filter-hide-button', 'このショップを非表示にする', () => setShopHidden(shopUrl, true));
        shopName.insertAdjacentElement('afterend', button);
      }
      if (button) button.hidden = isHidden;
    }
  }

  function syncShopPageButtonSize(followArea, button) {
    const followControl = [...followArea.querySelectorAll('button, a, input, [role="button"]')]
      .find((element) => !element.classList.contains('booth-shop-filter-shop-page-button'));
    if (!followControl) return;
    const height = followControl.getBoundingClientRect().height;
    if (height > 0) {
      button.style.height = `${height}px`;
      button.style.minHeight = '0';
    }
  }

  function applyShopPageButton() {
    const followArea = document.querySelector(SHOP_FOLLOW_SELECTOR);
    const shopUrl = getCurrentShopUrl();
    if (!followArea || !shopUrl) return;

    // BOOTHのフォローボタン領域の中に追加し、同じ行に並ぶようにします。
    followArea.classList.add('booth-shop-filter-follow-area');

    let button = followArea.querySelector('.booth-shop-filter-shop-page-button');
    const isHidden = hiddenShops.has(shopUrl);
    const label = isHidden ? '非表示を解除' : 'ショップを非表示';
    const title = isHidden ? 'このショップの非表示を解除する' : 'このショップを非表示にする';

    if (!button) {
      button = createButton(label, 'booth-shop-filter-shop-page-button', title, () => setShopHidden(shopUrl, !hiddenShops.has(shopUrl)));
      followArea.appendChild(button);
    } else {
      button.textContent = label;
      button.title = title;
      button.setAttribute('aria-label', title);
    }
    syncShopPageButtonSize(followArea, button);
  }

  function refreshPage() {
    if (refreshRunning) return;
    refreshRunning = true;
    try {
      applySearchResults();
      applyShopPageButton();
    } finally {
      refreshRunning = false;
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refreshPage();
    }, 120);
  }

  async function initialize() {
    await readHiddenShops();
    refreshPage();

    observer = new MutationObserver((mutations) => {
      // 拡張機能自身が追加したボタン・クラスの変更では再走査しません。
      const hasPageMutation = mutations.some((mutation) => {
        const target = mutation.target;
        if (target instanceof Element && target.closest('.booth-shop-filter-hide-button, .booth-shop-filter-shop-page-button')) return false;
        return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
          if (!(node instanceof Element)) return false;
          return !node.matches('.booth-shop-filter-hide-button, .booth-shop-filter-shop-page-button') && !node.closest('.booth-shop-filter-hide-button, .booth-shop-filter-shop-page-button');
        });
      });
      if (hasPageMutation) scheduleRefresh();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    const value = Array.isArray(changes[STORAGE_KEY].newValue) ? changes[STORAGE_KEY].newValue : [];
    hiddenShops = new Set(value.map(normalizeShopUrl).filter(Boolean));
    refreshPage();
  });

  window.addEventListener('resize', () => {
    const followArea = document.querySelector(SHOP_FOLLOW_SELECTOR);
    const button = followArea?.querySelector('.booth-shop-filter-shop-page-button');
    if (followArea && button) syncShopPageButtonSize(followArea, button);
  });

  initialize();
})();
